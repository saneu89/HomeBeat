import { readLyrics, writeLyrics, type LyricsRow } from '@/database/lyricsRepo';
import type { UnifiedItem } from '@/types/UnifiedItem';

import { lyricsKey, parseLrc, pickLyrics, type LrclibEntry, type Lyrics } from './lyrics';
import { playbackSettings } from './playbackSettings';
import { fetchWithTimeout } from './streams/fetchUtils';

/**
 * Liedtexte von LRCLIB (ohne Schlüssel), dauerhaft zwischengespeichert. Nicht Gefundenes wird nach einer Woche
 * erneut gesucht. User-Agent bewusst neutral, ohne App-Namen.
 */
const API = 'https://lrclib.net/api';
const HEADERS = { 'User-Agent': 'lyrics-client/1.0' };
const RETRY_AFTER_MS = 7 * 24 * 3_600_000;

const toLyrics = (row: Pick<LyricsRow, 'synced' | 'plain'>): Lyrics | null => {
  const lines = row.synced ? parseLrc(row.synced) : [];
  const plain = row.plain?.trim() ?? '';
  return lines.length > 0 || plain ? { lines, plain } : null;
};

async function get<T>(path: string, params: Record<string, string>): Promise<T | null> {
  const query = Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
  const res = await fetchWithTimeout(`${API}/${path}?${query.join('&')}`, { headers: HEADERS, timeoutMs: 12_000 });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`LRCLIB: HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function fetchEntries(item: UnifiedItem): Promise<LrclibEntry[]> {
  const song = { artist_name: item.artist.split(/,|;/)[0].trim(), track_name: item.title };
  const exact = item.durationSec ? await get<LrclibEntry>('get', { ...song, duration: String(Math.round(item.durationSec)) }) : null;
  if (exact?.syncedLyrics) return [exact];
  const found = (await get<LrclibEntry[]>('search', song)) ?? [];
  return exact ? [exact, ...found] : found;
}

const running = new Map<string, Promise<Lyrics | null>>();

/** Liedtext zum Song; null = es gibt keinen. Wirft nur, wenn weder Netz noch Zwischenspeicher helfen. */
export function loadLyrics(item: UnifiedItem): Promise<Lyrics | null> {
  if (item.type !== 'track' || item.isLive || !item.artist) return Promise.resolve(null);
  const key = lyricsKey(item);
  let job = running.get(key);
  if (!job) {
    job = load(item, key).finally(() => running.delete(key));
    running.set(key, job);
  }
  return job;
}

async function load(item: UnifiedItem, key: string): Promise<Lyrics | null> {
  const cached = await readLyrics(key).catch(() => null);
  const known = cached && toLyrics(cached);
  if (known || cached?.instrumental || playbackSettings.get().offlineMode) return known;
  if (cached && Date.now() - cached.fetched_at < RETRY_AFTER_MS) return null;
  const hit = pickLyrics(item, await fetchEntries(item));
  await writeLyrics(key, hit?.synced ?? null, hit?.plain ?? null, hit?.instrumental ?? false).catch(() => undefined);
  return hit && toLyrics(hit);
}
