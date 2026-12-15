import { foldText } from '@/services/matching';
import type { UnifiedItem } from '@/types/UnifiedItem';

import { getDb, transaction } from './db';
import { rowToItem, type TrackRow } from './libraryRepo';
import { upsertTrack } from './trackRepo';

/** Tabelle `downloads` (Migration 1). */
export type DownloadStatus = 'queued' | 'downloading' | 'paused' | 'done' | 'error';

export interface DownloadRow {
  track_id: string;
  status: DownloadStatus;
  file_uri: string | null;
  artwork_uri: string | null;
  bytes_total: number | null;
  bytes_done: number;
  bitrate_kbps: number | null;
  codec: string | null;
  loudness_db: number | null;
  error: string | null;
}

export async function listDownloadRows(): Promise<DownloadRow[]> {
  const db = await getDb();
  return db.getAllAsync<DownloadRow>('SELECT * FROM downloads ORDER BY created_at, track_id');
}

/** Fertige und laufende Downloads mit Metadaten, neueste zuerst. */
export async function listDownloadItems(): Promise<UnifiedItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<TrackRow>('SELECT t.* FROM downloads d JOIN tracks t ON t.id = d.track_id ORDER BY d.created_at DESC');
  return rows.map(rowToItem);
}

/** Fertige Downloads, in deren Titel, Künstler oder Album jedes Suchwort vorkommt (Suche im Offline-Modus). */
export async function searchDownloads(query: string): Promise<UnifiedItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<TrackRow>(
    "SELECT t.* FROM downloads d JOIN tracks t ON t.id = d.track_id WHERE d.status = 'done' ORDER BY d.created_at DESC",
  );
  const words = foldText(query).split(' ');
  return rows.map(rowToItem).filter((i) => {
    const text = foldText(`${i.title} ${i.artist} ${i.album ?? ''}`);
    return words.every((w) => text.includes(w));
  });
}

export async function getTrackItem(id: string): Promise<UnifiedItem | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<TrackRow>('SELECT * FROM tracks WHERE id = ?', id);
  return row ? rowToItem(row) : null;
}

/** Neue Einträge in die Warteschlange; vorhandene bleiben, fehlgeschlagene werden neu versucht. */
export async function queueDownloads(items: UnifiedItem[]): Promise<void> {
  const db = await getDb();
  await transaction(async () => {
    const now = Date.now();
    for (const [i, item] of items.entries()) {
      await upsertTrack(item);
      await db.runAsync(
        `INSERT INTO downloads (track_id, status, created_at, updated_at) VALUES (?, 'queued', ?, ?)
         ON CONFLICT (track_id) DO UPDATE SET status = 'queued', error = NULL, updated_at = excluded.updated_at
         WHERE downloads.status = 'error'`,
        item.id,
        now + i, // Reihenfolge der Liste bleibt erhalten
        now,
      );
    }
  });
}

/** Songs aller Playlists mit „Offline speichern“ einreihen, die noch fehlen. */
export async function queueKeptPlaylists(): Promise<void> {
  const db = await getDb();
  const now = Date.now();
  await db.runAsync(
    `INSERT OR IGNORE INTO downloads (track_id, status, created_at, updated_at)
     SELECT pi.track_id, 'queued', ? + MIN(pi.position), ? FROM playlist_items pi
     JOIN playlists p ON p.id = pi.playlist_id JOIN tracks t ON t.id = pi.track_id
     WHERE p.keep_offline = 1 AND t.is_live = 0 AND t.source != 'local' GROUP BY pi.track_id`,
    now,
    now,
  );
}

/** „Favoriten automatisch offline speichern“: alle Songs unter den Favoriten einreihen, die noch fehlen. */
export async function queueFavorites(): Promise<void> {
  const db = await getDb();
  const now = Date.now();
  await db.runAsync(
    `INSERT OR IGNORE INTO downloads (track_id, status, created_at, updated_at)
     SELECT f.track_id, 'queued', ?, ? FROM favorites f JOIN tracks t ON t.id = f.track_id
     WHERE t.type IN ('track', 'mix', 'podcast_episode') AND t.is_live = 0 AND t.source != 'local' AND t.unresolved = 0`,
    now,
    now,
  );
}

export async function setPlaylistKeepOffline(id: number, keep: boolean): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE playlists SET keep_offline = ? WHERE id = ?', keep ? 1 : 0, id);
}

export async function isPlaylistKeptOffline(id: number): Promise<boolean> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ keep_offline: number }>('SELECT keep_offline FROM playlists WHERE id = ?', id);
  return row?.keep_offline === 1;
}

export async function updateDownload(id: string, fields: Partial<Omit<DownloadRow, 'track_id'>>): Promise<void> {
  const keys = Object.keys(fields) as (keyof typeof fields)[];
  if (keys.length === 0) return;
  const db = await getDb();
  await db.runAsync(
    `UPDATE downloads SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE track_id = ?`,
    ...keys.map((k) => fields[k] ?? null),
    Date.now(),
    id,
  );
}

export async function deleteDownloadRows(ids: string[] | 'all'): Promise<void> {
  const db = await getDb();
  if (ids === 'all') {
    await db.runAsync('DELETE FROM downloads');
    await db.runAsync('UPDATE playlists SET keep_offline = 0');
    return;
  }
  for (const id of ids) await db.runAsync('DELETE FROM downloads WHERE track_id = ?', id);
}
