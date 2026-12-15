import { File } from 'expo-file-system';

import { foldText } from '@/services/matching';
import type { SourceId, UnifiedItem } from '@/types/UnifiedItem';

import { getDb } from './db';
import { rowToItem, type TrackRow } from './libraryRepo';

/** Tabelle `play_cache` (Migration 7): gehörte Songs als Datei, `last_used` entscheidet, was zuerst wegfällt. */
export interface PlayCacheRow {
  track_id: string;
  file_uri: string;
  bytes: number;
  /** Quelle, von der die Datei stammt (bei Ausweichquellen nicht die des Songs). */
  source: SourceId;
  bitrate_kbps: number | null;
  codec: string | null;
  loudness_db: number | null;
}

export async function addCachedPlay(row: PlayCacheRow): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO play_cache (track_id, file_uri, bytes, source, bitrate_kbps, codec, loudness_db, last_used)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    row.track_id,
    row.file_uri,
    row.bytes,
    row.source,
    row.bitrate_kbps,
    row.codec,
    row.loudness_db,
    Date.now(),
  );
}

/** Zwischengespeicherte Datei eines Songs; hat Android sie bei Platzmangel gelöscht, fällt auch der Eintrag weg. */
export async function getCachedPlay(trackId: string): Promise<PlayCacheRow | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<PlayCacheRow>('SELECT * FROM play_cache WHERE track_id = ?', trackId);
  if (!row) return null;
  if (new File(row.file_uri).exists) return row;
  await db.runAsync('DELETE FROM play_cache WHERE track_id = ?', trackId);
  return null;
}

export async function touchCachedPlay(trackId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE play_cache SET last_used = ? WHERE track_id = ?', Date.now(), trackId);
}

/** Älteste zuerst. */
export async function listCachedPlays(): Promise<PlayCacheRow[]> {
  const db = await getDb();
  return db.getAllAsync<PlayCacheRow>('SELECT * FROM play_cache ORDER BY last_used, rowid');
}

export async function deleteCachedPlay(trackId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM play_cache WHERE track_id = ?', trackId);
}

/** Songs, die ohne Netz spielen (fertige Downloads und Hör-Cache), in deren Titel, Künstler oder Album jedes Suchwort vorkommt. */
export async function searchStoredTracks(query: string): Promise<UnifiedItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<TrackRow>(
    `SELECT t.* FROM tracks t
     LEFT JOIN downloads d ON d.track_id = t.id AND d.status = 'done' LEFT JOIN play_cache c ON c.track_id = t.id
     WHERE d.track_id IS NOT NULL OR c.track_id IS NOT NULL
     ORDER BY d.created_at DESC, c.last_used DESC`,
  );
  const words = foldText(query).split(' ');
  return rows.map(rowToItem).filter((i) => {
    const text = foldText(`${i.title} ${i.artist} ${i.album ?? ''}`);
    return words.every((w) => text.includes(w));
  });
}
