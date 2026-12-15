import { getDb } from './db';
import { rowToItem, type TrackRow } from './libraryRepo';

import { lyricsKey } from '@/services/lyrics';

/** Tabelle `lyrics_cache` (Migration 1). Eine Zeile ohne Text bedeutet: gesucht und nichts gefunden. */
export interface LyricsRow {
  synced: string | null;
  plain: string | null;
  instrumental: number;
  fetched_at: number;
}

export async function readLyrics(key: string): Promise<LyricsRow | null> {
  const db = await getDb();
  return db.getFirstAsync<LyricsRow>('SELECT synced, plain, instrumental, fetched_at FROM lyrics_cache WHERE cache_key = ?', key);
}

export async function writeLyrics(key: string, synced: string | null, plain: string | null, instrumental: boolean): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'INSERT OR REPLACE INTO lyrics_cache (cache_key, synced, plain, instrumental, fetched_at) VALUES (?, ?, ?, ?, ?)',
    key,
    synced,
    plain,
    instrumental ? 1 : 0,
    Date.now(),
  );
}

/** „Cache leeren“: Texte heruntergeladener Songs bleiben. */
export async function clearLyrics(): Promise<void> {
  const db = await getDb();
  const songs = await db.getAllAsync<TrackRow>('SELECT t.* FROM downloads d JOIN tracks t ON t.id = d.track_id');
  const keep = JSON.stringify(songs.map((r) => lyricsKey(rowToItem(r))));
  await db.runAsync('DELETE FROM lyrics_cache WHERE cache_key NOT IN (SELECT value FROM json_each(?))', keep);
}
