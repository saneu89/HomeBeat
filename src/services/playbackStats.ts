import { getSetting, setSetting } from '@/database/settingsRepo';

import { logMetrics, metricsAllowed, onConsentChange, reportWarning, whenConsentLoaded } from './observe';
import { HOST_UNREACHABLE, wayOf } from './streams/health';

/**
 * Tageszusammenfassung der Wiedergabe für Expo Observe (Ereignis `playback.daily`). Gezählt wird nur mit der
 * neuen Zustimmung und nie in der privaten Sitzung (`metricsAllowed`), gesendet beim nächsten Start nach Tagesende,
 * höchstens eine je Tag. Nur Zahlen und Weg-Schlüssel (z. B. `yt-direct:YTMUSIC`) mit Fehlercode – nie Titel,
 * Künstler, Video-IDs, Adressen oder Token. Die Song-IDs für die Warnung „YouTube-Ablehnung“ bleiben auf dem Handy.
 * UI-frei (wird über AudioPlayerService und StreamResolver geladen).
 */

const KEY = 'playbackStats';
const DAY_MS = 24 * 60 * 60 * 1000;
/** Startzeiten, aus denen Mittelwert und Median gerechnet werden; mehr Songs am Tag zählen nur noch mit. */
const MAX_TIMES = 500;
/** So viele Wege höchstens je Zusammenfassung (Observe nimmt 128 Attribute je Eintrag). */
const MAX_WAYS = 40;
const SLOW_MS = 8000;
/** Ab so vielen verschiedenen Songs mit Ablehnung binnen 24 h kommt die Warnung. */
const REJECT_SONGS = 3;
const YTMUSIC_WAYS = new Set(['yt-direct:YTMUSIC', 'yt-direct:frisch']);

export type StartKind = 'stream' | 'handy' | 'cache';
export type NetKind = 'wlan' | 'mobil' | 'sonst';
export type PoTokenEvent = 'gut' | 'schlecht' | 'fehler' | '403';

interface DayStats {
  day: string;
  songs: Record<StartKind, number>;
  times: number[];
  slow: number;
  stalls: number;
  net: Record<NetKind, number>;
  ways: Record<string, { ok: number; fail: Record<string, number> }>;
  pot: Record<PoTokenEvent, number>;
}

interface Stored {
  current: DayStats | null;
  /** Abgeschlossene, noch nicht gesendete Tage (höchstens eine Woche). */
  pending: DayStats[];
  sent: string[];
  /** Song-ID → Zeitpunkt der letzten YTMUSIC-Ablehnung; nur lokal. */
  rejects: Record<string, number>;
  warned?: string;
}

const empty = (): Stored => ({ current: null, pending: [], sent: [], rejects: {} });
let state: Stored = empty();
let loaded = false;

/** Tag in Ortszeit, z. B. „2026-12-29“. */
export const dayOf = (at: number): string => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const newDay = (day: string): DayStats => ({
  day,
  songs: { stream: 0, handy: 0, cache: 0 },
  times: [],
  slow: 0,
  stalls: 0,
  net: { wlan: 0, mobil: 0, sonst: 0 },
  ways: {},
  pot: { gut: 0, schlecht: 0, fehler: 0, '403': 0 },
});

/** Kurzer Fehlercode aus einer Fehlermeldung – nie die Meldung selbst (sie kann Video-ID oder Adresse enthalten). */
export function failCode(reason: string): string {
  if (/App war angehalten/.test(reason)) return 'angehalten';
  if (reason.startsWith(HOST_UNREACHABLE)) return 'Server-nicht-erreichbar';
  if (/kein PO-Token/.test(reason)) return tokenCode(reason);
  const status = /HTTP (\d{3})/.exec(reason)?.[1];
  if (status) return status;
  if (NO_NET.test(reason)) return 'kein-Netz';
  if (/zeitüberschreitung|timed? ?out|\babort(ed)?\b/i.test(reason)) return 'Zeitlimit';
  if (/Hörprobe/.test(reason)) return 'Hörprobe';
  return /\b([A-Z][A-Z_]{3,})\b/.exec(reason.replace(/\([A-Z_]+\)/g, ''))?.[1] ?? 'sonst';
}

const NO_NET = /network request failed|fetch failed|failed to fetch|unable to resolve host|failed to connect|connection (reset|refused|closed|abort)|offline/i;

/**
 * Warum kein PO-Token kam. Abgelehnt hat YouTube nur, wenn es geantwortet hat: Create/GenerateIT mit HTTP 4xx
 * (`Token-403` …) oder eine Antwort ohne brauchbaren Inhalt (`Token-abgelehnt`). Netz, Hintergrund, Zeitlimit,
 * Serverstörung (5xx) und BotGuard in der WebView liegen nicht an einer Ablehnung.
 */
function tokenCode(reason: string): string {
  const status = /PO-Token: \w+ HTTP (\d{3})/.exec(reason)?.[1];
  if (status) return `Token-${status}`;
  if (NO_NET.test(reason)) return 'Token-kein-Netz';
  if (/WebView nicht bereit|im Hintergrund/i.test(reason)) return 'Token-Hintergrund';
  if (/zeitüberschreitung|timed? ?out|\babort(ed)?\b/i.test(reason)) return 'Token-Zeitlimit';
  if (/unerwartete Antwort|Challenge unlesbar|Challenge ohne|GenerateIT ohne/.test(reason)) return 'Token-abgelehnt';
  if (/BotGuard|Minter|Token ungültig/.test(reason)) return 'Token-BotGuard';
  return 'Token-sonst';
}

/** Zählt als Ablehnung durch YouTube: HTTP 403 beim Abruf oder ein Token, den YouTube verweigert hat. */
const isRejection = (code: string) => code === '403' || code === 'Token-abgelehnt' || /^Token-4\d\d$/.test(code);

function today(now: number): DayStats {
  const day = dayOf(now);
  if (state.current?.day !== day) {
    if (state.current && !state.sent.includes(state.current.day)) state.pending = [...state.pending, state.current].slice(-7);
    state.current = newDay(day);
  }
  return state.current;
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleSave() {
  saveTimer ??= setTimeout(() => {
    saveTimer = undefined;
    void saveStats();
  }, 5000);
}

export async function saveStats(): Promise<void> {
  if (!loaded) return;
  await setSetting(KEY, JSON.stringify(state)).catch(() => undefined);
}

/** Zählt nur, wenn erlaubt und der gespeicherte Stand gelesen ist (sonst überschriebe er ihn). */
function count(now: number, change: (d: DayStats) => void) {
  if (!loaded || !metricsAllowed()) return;
  change(today(now));
  scheduleSave();
}

/** Ein Song hat angefangen zu spielen (kein Vorladen). `ms` = Zeit bis zum ersten Ton, nur bei angetippten. */
export function noteSongStart(kind: StartKind, net: NetKind, ms?: number, now = Date.now()): void {
  count(now, (d) => {
    d.songs[kind]++;
    d.net[net]++;
    if (ms === undefined) return;
    if (d.times.length < MAX_TIMES) d.times.push(Math.round(ms));
    if (ms > SLOW_MS) d.slow++;
  });
}

export const noteStall = (now = Date.now()): void => count(now, (d) => void d.stalls++);

export const notePoToken = (event: PoTokenEvent, now = Date.now()): void => count(now, (d) => void d.pot[event]++);

/** Ergebnis eines Abrufwegs; `songId` bleibt auf dem Handy und zählt nur verschiedene Songs für die Warnung. */
export function noteWay(key: string, ok: boolean, reason = '', songId = '', now = Date.now()): void {
  const code = ok ? '' : failCode(reason);
  count(now, (d) => {
    const way = d.ways[key] ?? (Object.keys(d.ways).length < MAX_WAYS ? (d.ways[key] = { ok: 0, fail: {} }) : undefined);
    if (!way) return;
    if (ok) way.ok++;
    else way.fail[code] = (way.fail[code] ?? 0) + 1;
  });
  if (!ok && YTMUSIC_WAYS.has(wayOf(key)) && isRejection(code) && songId && loaded && metricsAllowed()) checkRejections(songId, now);
}

function checkRejections(songId: string, now: number) {
  state.rejects[songId] = now;
  for (const [id, at] of Object.entries(state.rejects)) if (now - at >= DAY_MS) delete state.rejects[id];
  const songs = Object.keys(state.rejects).length;
  const day = dayOf(now);
  if (songs < REJECT_SONGS || state.warned === day) return;
  // Fehlercodes je Weg, auch aus dem Abgleich („match:yt:yt-direct:YTMUSIC“) zusammengezählt.
  const fails: Record<string, Record<string, number>> = {};
  for (const [key, way] of Object.entries(state.current?.ways ?? {})) {
    const k = wayOf(key);
    if (!YTMUSIC_WAYS.has(k)) continue;
    const into = (fails[k] ??= {});
    for (const [code, n] of Object.entries(way.fail)) into[code] = (into[code] ?? 0) + n;
  }
  const sent = reportWarning('YouTube-Ablehnung', `YouTube lehnt YTMUSIC ab: ${songs} Songs in 24 h`, {
    'homebeat.art': 'youtube-ablehnung',
    'homebeat.songs': songs,
    ...Object.fromEntries(Object.entries(fails).map(([k, f]) => [`homebeat.${k}`, codes(f)])),
  });
  if (sent) state.warned = day;
  scheduleSave();
}

const codes = (fail: Record<string, number>) =>
  Object.entries(fail)
    .map(([code, n]) => `${code}:${n}`)
    .join(',');

/** Attribute einer Tageszusammenfassung (reine Funktion, für Tests). */
export function dailyAttributes(d: DayStats): Record<string, string | number> {
  const times = [...d.times].sort((a, b) => a - b);
  const mid = times.length >> 1;
  const median = times.length === 0 ? 0 : times.length % 2 ? times[mid] : Math.round((times[mid - 1] + times[mid]) / 2);
  const attrs: Record<string, string | number> = {
    'homebeat.tag': d.day,
    'homebeat.songs': d.songs.stream + d.songs.handy + d.songs.cache,
    'homebeat.songs.stream': d.songs.stream,
    'homebeat.songs.handy': d.songs.handy,
    'homebeat.songs.zwischenspeicher': d.songs.cache,
    'homebeat.start.anzahl': times.length,
    'homebeat.start.mittel_ms': times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0,
    'homebeat.start.median_ms': median,
    'homebeat.start.laengste_ms': times.at(-1) ?? 0,
    'homebeat.start.ueber_8s': d.slow,
    'homebeat.nachladen': d.stalls,
    'homebeat.netz.wlan': d.net.wlan,
    'homebeat.netz.mobil': d.net.mobil,
    'homebeat.netz.sonst': d.net.sonst,
    'homebeat.potoken.gut': d.pot.gut,
    'homebeat.potoken.schlecht': d.pot.schlecht,
    'homebeat.potoken.fehler': d.pot.fehler,
    'homebeat.potoken.403': d.pot['403'],
  };
  for (const [key, way] of Object.entries(d.ways)) {
    attrs[`homebeat.weg.${key}.ok`] = way.ok;
    const failed = codes(way.fail);
    if (failed) attrs[`homebeat.weg.${key}.fehler`] = failed;
  }
  return attrs;
}

/** Beim Start: gespeicherten Stand lesen und abgeschlossene Tage senden. */
export async function startPlaybackStats(now = Date.now()): Promise<void> {
  await whenConsentLoaded();
  try {
    const saved = JSON.parse((await getSetting(KEY)) ?? 'null') as Stored | null;
    if (saved && typeof saved === 'object' && Array.isArray(saved.pending)) state = { ...empty(), ...saved };
  } catch {
    state = empty();
  }
  loaded = true;
  if (!metricsAllowed()) return;
  today(now); // schiebt einen vergangenen Tag nach `pending`
  for (const d of state.pending) {
    if (state.sent.includes(d.day)) continue;
    if (logMetrics('playback.daily', dailyAttributes(d))) state.sent = [...state.sent, d.day].slice(-14);
  }
  state.pending = [];
  await saveStats();
}

/** Widerruf: alle Zähler weg. */
onConsentChange((full) => {
  if (full) return;
  state = empty();
  if (loaded) void setSetting(KEY, JSON.stringify(state)).catch(() => undefined);
});

/** Nur für Tests. */
export const statsState = (): Stored => state;
