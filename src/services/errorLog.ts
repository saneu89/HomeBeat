import { getSetting, setSetting } from '@/database/settingsRepo';

import { privateSession } from './privacy';

/**
 * Letzte Abspielfehler (auch Abstürze von Bildschirmen), Unterbrechungen und Ladezeiten für Einstellungen → Diagnose
 * und „Feedback senden“. Seit v9.3 (Block 7) auch nach dem Schließen der App: settings-Schlüssel `errorLog`, je Liste die
 * letzten 50, höchstens 14 Tage. In der privaten Sitzung bleibt alles nur im Speicher.
 */
export interface PlaybackErrorEntry {
  at: number;
  song: string;
  message: string;
  details: string[];
  /** In der privaten Sitzung entstanden: wird nicht gespeichert. */
  private?: boolean;
}

const KEY = 'errorLog';
const MAX = 50;
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const entries: PlaybackErrorEntry[] = [];
const starts: PlaybackErrorEntry[] = [];

function add(list: PlaybackErrorEntry[], entry: Omit<PlaybackErrorEntry, 'at'>): PlaybackErrorEntry {
  const added: PlaybackErrorEntry = { ...entry, at: Date.now(), ...(privateSession.get() && { private: true }) };
  list.unshift(added);
  list.length = Math.min(list.length, MAX);
  scheduleSave();
  return added;
}

/** Liefert den Eintrag, damit sich der Ausgang einer Unterbrechung nachtragen lässt (gespeichert wird kurz danach). */
export const logPlaybackError = (entry: Omit<PlaybackErrorEntry, 'at'>) => add(entries, entry);

/** Ein Song hat angefangen: wie lange es gedauert hat und womit. */
export const logStart = (entry: Omit<PlaybackErrorEntry, 'at'>) => add(starts, entry);

export const recentStarts = (): readonly PlaybackErrorEntry[] => starts;

export function recentPlaybackErrors(): readonly PlaybackErrorEntry[] {
  return entries;
}

/** Als Text für Berichte; leer, wenn nichts gespielt wurde. */
export const playbackErrorLines = (): string[] => [...lines('Letzte Abspielfehler:', entries), ...lines('Ladezeiten:', starts)];

function lines(title: string, list: PlaybackErrorEntry[]): string[] {
  if (list.length === 0) return [];
  return [
    title,
    ...list.flatMap((e) => [`${new Date(e.at).toLocaleString('de-DE')} – ${e.song}: ${e.message}`, ...e.details.map((d) => `  ${d}`)]),
  ];
}

// ── Speichern ─────────────────────────────────────────────

const fresh = (list: unknown, now: number): PlaybackErrorEntry[] =>
  (Array.isArray(list) ? list : []).filter(
    (e): e is PlaybackErrorEntry =>
      typeof e === 'object' && e !== null && typeof e.at === 'number' && now - e.at < MAX_AGE_MS && typeof e.song === 'string' && typeof e.message === 'string' && Array.isArray(e.details),
  );

/** Reine Funktion: was gespeichert wird (ohne private Einträge, nur frische, je Liste höchstens 50). */
export function storedLog(errors: readonly PlaybackErrorEntry[], startList: readonly PlaybackErrorEntry[], now: number) {
  const keep = (list: readonly PlaybackErrorEntry[]) => fresh(list.filter((e) => !e.private), now).slice(0, MAX);
  return { errors: keep(errors), starts: keep(startList) };
}

let loaded = false;
let timer: ReturnType<typeof setTimeout> | null = null;

// Kurz warten: Unterbrechungen bekommen ihren Ausgang erst nach dem Eintragen.
function scheduleSave() {
  if (!loaded || timer) return;
  timer = setTimeout(() => {
    timer = null;
    void saveErrorLog();
  }, 5000);
}

export async function saveErrorLog(now = Date.now()): Promise<void> {
  if (!loaded) return;
  await setSetting(KEY, JSON.stringify(storedLog(entries, starts, now))).catch(() => undefined);
}

/** Beim App-Start: gespeicherte Einträge hinter die schon neu entstandenen hängen. */
export async function loadErrorLog(now = Date.now()): Promise<void> {
  if (loaded) return;
  let data: { errors?: unknown; starts?: unknown } = {};
  try {
    data = JSON.parse((await getSetting(KEY)) ?? '{}') as typeof data;
  } catch {
    // beschädigt → leer anfangen
  }
  entries.push(...fresh(data.errors, now));
  starts.push(...fresh(data.starts, now));
  entries.length = Math.min(entries.length, MAX);
  starts.length = Math.min(starts.length, MAX);
  loaded = true;
  scheduleSave();
}
