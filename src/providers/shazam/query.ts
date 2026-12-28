import { fetchWithTimeout } from '@/services/streams/fetchUtils';
import { withoutToken } from '@/utils/redact';

import { installationId, shazamClient, type ShazamClient } from './client';

/** Ein erkannter Song, wie ihn der Dienst nennt. */
export interface RecognizedSong {
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
  isrc?: string;
  /** Kennung des Songs beim Dienst. */
  key?: string;
}

export type QueryResult = { match: RecognizedSong } | { match: null };

/** Letzte Abfragen für die Diagnose (nur im Speicher). */
export interface QueryLog {
  at: number;
  ms: number;
  seconds: number;
  status?: number;
  result: string;
}
const LOG_SIZE = 10;
const log: QueryLog[] = [];
export const recentQueries = (): readonly QueryLog[] => log;
function remember(entry: QueryLog) {
  log.unshift(entry);
  log.length = Math.min(log.length, LOG_SIZE);
}

interface Section {
  type?: string;
  metadata?: { title?: string; text?: string }[];
}
interface Track {
  key?: string;
  title?: string;
  subtitle?: string;
  isrc?: string;
  images?: { coverart?: string; coverarthq?: string };
  sections?: Section[];
}

/** Antwort des Dienstes → Song; fehlt Titel oder Künstler, zählt es nicht als Treffer. */
export function parseAnswer(json: unknown): RecognizedSong | null {
  const track = (json as { track?: Track } | null)?.track;
  if (!track?.title?.trim() || !track.subtitle?.trim()) return null;
  const metadata = track.sections?.find((s) => s.type === 'SONG')?.metadata ?? [];
  const album = metadata.find((m) => m.title === 'Album')?.text?.trim();
  return {
    title: track.title.trim(),
    artist: track.subtitle.trim(),
    album: album || undefined,
    artworkUrl: track.images?.coverarthq || track.images?.coverart || undefined,
    isrc: track.isrc || undefined,
    key: track.key || undefined,
  };
}

export function requestUrl(client: ShazamClient, tag: string, installation: string): string {
  return client.endpoint
    .replace('{language}', client.language)
    .replace('{country}', client.country)
    .replace('{tag}', tag)
    .replace('{installation}', installation);
}

/** Schickt nur den Fingerabdruck (Base64, `toBase64`) mit Zeit und Zeitzone, keinen Ton und keinen Standort. */
export async function querySignature(signature: string, sampleMs: number, signal?: AbortSignal, client = shazamClient()): Promise<QueryResult> {
  const started = Date.now();
  const seconds = Math.round(sampleMs / 100) / 10;
  let status: number | undefined;
  try {
    const now = Date.now();
    const response = await fetchWithTimeout(requestUrl(client, crypto.randomUUID().toUpperCase(), (await installationId()).toUpperCase()), {
      method: 'POST',
      timeoutMs: client.timeoutMs,
      signal,
      headers: {
        'User-Agent': client.userAgent,
        'Content-Language': client.language,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        signature: { uri: `data:audio/vnd.shazam.sig;base64,${signature}`, samplems: Math.round(sampleMs), timestamp: now },
        timestamp: now,
        timezone: client.timezone,
      }),
    });
    status = response.status;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const match = parseAnswer(await response.json());
    remember({ at: started, ms: Date.now() - started, seconds, status, result: match ? `${match.artist} – ${match.title}` : 'kein Treffer' });
    return { match };
  } catch (e) {
    if (!signal?.aborted) remember({ at: started, ms: Date.now() - started, seconds, status, result: withoutToken(e instanceof Error ? e.message : String(e)) });
    throw e;
  }
}
