import { SOURCE_BADGE, type SourceId } from '@/types/UnifiedItem';

/**
 * Fern-Konfiguration (Master-Prompt v8.7): öffentlich lesbare JSON-Datei mit Einstellungen –
 * kein Code, keine Schlüssel. Leer = aus (es gelten gespeicherte bzw. eingebaute Werte).
 * Erwartet wird die „Raw“-Adresse, z. B.
 * https://raw.githubusercontent.com/<nutzer>/homebeat-config/main/remote-config.json
 * Aufbau und Erklärung: remote-config.example.json im Projektordner.
 */
export const REMOTE_CONFIG_URL = 'https://raw.githubusercontent.com/saneu89/homebeat-config/main/remote-config.json';

export const REMOTE_SCHEMA_VERSION = 1;

export interface InstanceRules {
  add: string[];
  block: string[];
}

/** Geprüfte Fern-Konfiguration; fehlende Felder = eingebaute Werte. */
export interface RemoteConfig {
  configVersion?: string;
  /** Reihenfolge der YouTube-Client-Typen (nur bekannte werden genutzt; nicht genannte folgen danach). */
  youtubeClientOrder?: string[];
  /** Abgeschaltete Abrufwege: genauer Schlüssel („yt-direct:IOS“) oder Anfang („invidious“ = alle Invidious-Wege). */
  disabledAttempts?: string[];
  /** Quellen bei Totalausfall abschalten (Suche und Abspielen). */
  disabledSources?: SourceId[];
  instances?: { invidious?: InstanceRules; piped?: InstanceRules };
  timeoutsMs?: { streamAttempt?: number; search?: Partial<Record<SourceId, number>> };
  app?: { latestVersion: string; downloadUrl: string; message?: string; minimumVersion?: string };
  /** Kurze Mitteilung ohne Update, einmal je `id` im Fenster „Was ist neu“ (Plan v9.0, A3). */
  news?: { id: string; text: string };
  /** Songerkennung (Plan v9.2, S3): `enabled: false` blendet den Mikrofon-Knopf aus; übrige Felder ersetzen Werte aus `providers/shazam/client.ts`. */
  shazam?: ShazamRemote;
}

export interface ShazamRemote {
  enabled?: boolean;
  /** Adresse mit den Platzhaltern {language}, {country}, {tag}, {installation}. */
  endpoint?: string;
  userAgent?: string;
  language?: string;
  country?: string;
  timeoutMs?: number;
}

const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 60_000;
const MAX_LIST = 50;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const VERSION = /^\d+(\.\d+){0,3}$/;
const ATTEMPT_KEY = /^[a-z0-9-]+(:[A-Za-z0-9_-]+)*$/;
const CLIENT = /^[A-Z][A-Z0-9_]*$/;
const SOURCES = new Set(Object.keys(SOURCE_BADGE));

function strings(v: unknown, test: (s: string) => boolean): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return [...new Set(v.filter((s): s is string => typeof s === 'string' && test(s)))].slice(0, MAX_LIST);
}

function httpsUrl(s: string): boolean {
  try {
    return new URL(s).protocol === 'https:';
  } catch {
    return false;
  }
}

const timeout = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= MIN_TIMEOUT_MS && v <= MAX_TIMEOUT_MS ? Math.round(v) : undefined);

function instanceRules(v: unknown): InstanceRules | undefined {
  if (!isObj(v)) return undefined;
  // Instanzen nur als https-Ursprung ohne Pfad, Schrägstrich am Ende weg.
  const host = (s: string) => httpsUrl(s) && new URL(s).pathname.replace(/\/$/, '') === '';
  return {
    add: (strings(v.add, host) ?? []).map((s) => s.replace(/\/$/, '')),
    block: (strings(v.block, host) ?? []).map((s) => s.replace(/\/$/, '')),
  };
}

/**
 * Streng prüfen: falsche schemaVersion → Fehler (ganze Datei verworfen);
 * unbekannte Felder und ungültige Einzelwerte werden ignoriert.
 */
export function parseRemoteConfig(raw: unknown): RemoteConfig {
  if (!isObj(raw)) throw new Error('keine JSON-Objekt-Datei');
  if (raw.schemaVersion !== REMOTE_SCHEMA_VERSION) throw new Error(`schemaVersion ${String(raw.schemaVersion)} wird nicht unterstützt`);
  const out: RemoteConfig = {};
  if (typeof raw.configVersion === 'string' && raw.configVersion.length <= 40) out.configVersion = raw.configVersion;
  if (isObj(raw.youtube)) out.youtubeClientOrder = strings(raw.youtube.clientOrder, (s) => CLIENT.test(s));
  out.disabledAttempts = strings(raw.disabledAttempts, (s) => ATTEMPT_KEY.test(s));
  out.disabledSources = strings(raw.disabledSources, (s) => SOURCES.has(s)) as SourceId[] | undefined;
  if (isObj(raw.instances)) out.instances = { invidious: instanceRules(raw.instances.invidious), piped: instanceRules(raw.instances.piped) };
  if (isObj(raw.timeoutsMs)) {
    const search: Partial<Record<SourceId, number>> = {};
    if (isObj(raw.timeoutsMs.search)) {
      for (const [k, v] of Object.entries(raw.timeoutsMs.search)) if (SOURCES.has(k) && timeout(v)) search[k as SourceId] = timeout(v);
    }
    out.timeoutsMs = { streamAttempt: timeout(raw.timeoutsMs.streamAttempt), search };
  }
  if (isObj(raw.app)) {
    const { latestVersion, downloadUrl, message, minimumVersion } = raw.app;
    if (typeof latestVersion === 'string' && VERSION.test(latestVersion) && typeof downloadUrl === 'string' && httpsUrl(downloadUrl)) {
      out.app = {
        latestVersion,
        downloadUrl,
        message: typeof message === 'string' ? message.slice(0, 500) : undefined,
        minimumVersion: typeof minimumVersion === 'string' && VERSION.test(minimumVersion) ? minimumVersion : undefined,
      };
    }
  }
  if (isObj(raw.news) && typeof raw.news.id === 'string' && typeof raw.news.text === 'string' && raw.news.id && raw.news.text.trim()) {
    out.news = { id: raw.news.id.slice(0, 40), text: raw.news.text.trim().slice(0, 500) };
  }
  if (isObj(raw.shazam)) {
    const { enabled, endpoint, userAgent, language, country, timeoutMs } = raw.shazam;
    out.shazam = {
      enabled: typeof enabled === 'boolean' ? enabled : undefined,
      endpoint: typeof endpoint === 'string' && httpsUrl(endpoint.replace(/[{}]/g, '')) ? endpoint : undefined,
      userAgent: typeof userAgent === 'string' && /^[\x20-\x7e]{1,200}$/.test(userAgent) ? userAgent : undefined,
      language: typeof language === 'string' && /^[a-z]{2}$/.test(language) ? language : undefined,
      country: typeof country === 'string' && /^[A-Z]{2}$/.test(country) ? country : undefined,
      timeoutMs: timeout(timeoutMs),
    };
  }
  return out;
}

/** Versionen vergleichen („0.10.0“ > „0.9.1“): < 0, 0, > 0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Abrufweg abgeschaltet? Genauer Schlüssel oder Anfang bis zu einem Doppelpunkt. */
export function isAttemptDisabled(config: RemoteConfig, key: string): boolean {
  return (config.disabledAttempts ?? []).some((d) => key === d || key.startsWith(`${d}:`));
}
