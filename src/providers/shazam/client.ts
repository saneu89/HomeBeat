import type { ShazamRemote } from '@/config/remote';
import { getSetting, setSetting } from '@/database/settingsRepo';
import { remoteConfig } from '@/services/RemoteConfigService';

/**
 * Alle Werte, mit denen HomeBeat beim Shazam-Dienst auftritt (Plan v9.2, S3), an einer Stelle.
 * Ändert der Dienst etwas, lassen sie sich über das Feld `shazam` der Fern-Konfiguration ersetzen, ohne Update.
 * Die Gerätekennung ist ein allgemeines Android-Gerät, nicht das echte Handy; Standort wird nie geschickt.
 */
export const SHAZAM_DEFAULTS = {
  endpoint:
    'https://amp.shazam.com/discovery/v5/{language}/{country}/android/-/tag/{tag}/{installation}' +
    '?sync=true&webv3=true&sampling=true&connected=&shazamapiversion=v3&sharehub=true&video=v3',
  userAgent: 'Dalvik/2.1.0 (Linux; U; Android 14; Pixel 8 Build/AP2A.240805.005)',
  language: 'de',
  country: 'DE',
  /** Je Abfrage (Plan: ca. 8 s). */
  timeoutMs: 8000,
} as const;

const INSTALLATION_KEY = 'shazamInstallation';

export interface ShazamClient {
  enabled: boolean;
  endpoint: string;
  userAgent: string;
  language: string;
  country: string;
  timeoutMs: number;
  timezone: string;
}

/** Eingebaute Werte, überschrieben von der Fern-Konfiguration. */
export function shazamClient(remote: ShazamRemote = remoteConfig().shazam ?? {}): ShazamClient {
  const pick = <K extends keyof typeof SHAZAM_DEFAULTS>(key: K) => remote[key] ?? SHAZAM_DEFAULTS[key];
  let timezone = 'Europe/Berlin';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || timezone;
  } catch {
    // Ohne Intl-Zeitzonen bleibt die eingebaute.
  }
  return {
    enabled: remote.enabled !== false,
    endpoint: pick('endpoint'),
    userAgent: pick('userAgent'),
    language: pick('language'),
    country: pick('country'),
    timeoutMs: pick('timeoutMs'),
    timezone,
  };
}

/** Zufällige Kennung dieser Installation, einmal erzeugt und gespeichert (nicht in der Sicherung). */
export async function installationId(): Promise<string> {
  const stored = await getSetting(INSTALLATION_KEY);
  if (stored) return stored;
  const id = crypto.randomUUID();
  await setSetting(INSTALLATION_KEY, id);
  return id;
}
