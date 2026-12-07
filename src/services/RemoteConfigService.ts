import { parseRemoteConfig, REMOTE_CONFIG_URL, type RemoteConfig } from '@/config/remote';
import { getSetting, setSetting } from '@/database/settingsRepo';

import { fetchWithTimeout } from './streams/fetchUtils';

/**
 * Fern-Konfiguration laden (Master-Prompt v8.7): beim Start zuerst die in SQLite gespeicherte
 * Fassung, dann im Hintergrund (Zeitlimit 3 s) die aktuelle Datei. Start wird nie verzögert;
 * ohne Netz oder bei ungültiger Datei bleibt die gespeicherte bzw. die eingebaute (leere) Fassung.
 */
const FETCH_TIMEOUT_MS = 3000;
const STORE_KEY = 'remoteConfig';

interface Stored {
  raw: unknown;
  fetchedAt: number;
}

let config: RemoteConfig = {};
let status: { origin: 'eingebaut' | 'gespeichert' | 'aktuell'; fetchedAt?: number; error?: string } = { origin: 'eingebaut' };
let started: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** Aktuell geltende Werte (synchron, für StreamResolver, Clients, Suche). */
export function remoteConfig(): RemoteConfig {
  return config;
}

export function remoteConfigStatus() {
  return { ...status, version: config.configVersion, url: REMOTE_CONFIG_URL };
}

export function onRemoteConfigChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function apply(raw: unknown, origin: 'gespeichert' | 'aktuell', fetchedAt: number) {
  config = parseRemoteConfig(raw);
  status = { origin, fetchedAt };
  listeners.forEach((l) => l());
}

async function fetchFresh(): Promise<void> {
  if (!REMOTE_CONFIG_URL) return;
  try {
    const res = await fetchWithTimeout(REMOTE_CONFIG_URL, { timeoutMs: FETCH_TIMEOUT_MS, headers: { 'Cache-Control': 'no-cache' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw: unknown = await res.json();
    const fetchedAt = Date.now();
    apply(raw, 'aktuell', fetchedAt); // wirft bei ungültiger Datei → gespeicherte Fassung bleibt
    await setSetting(STORE_KEY, JSON.stringify({ raw, fetchedAt } satisfies Stored));
  } catch (e) {
    status = { ...status, error: e instanceof Error ? e.message : String(e) };
    listeners.forEach((l) => l());
  }
}

/** Einmal beim Start aufrufen (nicht abwarten). */
export function initRemoteConfig(): Promise<void> {
  started ??= (async () => {
    try {
      const stored = await getSetting(STORE_KEY);
      if (stored) {
        const s = JSON.parse(stored) as Stored;
        apply(s.raw, 'gespeichert', s.fetchedAt);
      }
    } catch {
      // Gespeicherte Fassung unlesbar (z. B. ältere schemaVersion) → eingebaute Werte.
    }
    await fetchFresh();
  })();
  return started;
}

/** Für „Jetzt nach Updates suchen“: Datei sofort neu holen. */
export function refreshRemoteConfig(): Promise<void> {
  return fetchFresh();
}
