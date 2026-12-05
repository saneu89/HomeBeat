import type { ItemType, SourceId, UnifiedItem } from '@/types/UnifiedItem';

import { getDb } from './db';

export interface TrackRow {
  id: string;
  type: string;
  title: string;
  artist: string;
  album: string | null;
  duration_sec: number | null;
  artwork_url: string | null;
  source: string;
  is_live: number;
  is_explicit: number;
  isrc: string | null;
}

export function rowToItem(row: TrackRow): UnifiedItem {
  return {
    id: row.id,
    type: row.type as ItemType,
    title: row.title,
    artist: row.artist,
    album: row.album ?? undefined,
    durationSec: row.duration_sec ?? undefined,
    artworkUrl: row.artwork_url ?? undefined,
    source: row.source as SourceId,
    isLive: row.is_live === 1,
    isExplicit: row.is_explicit === 1,
    isrc: row.isrc ?? undefined,
  };
}

export interface LibraryCounts {
  favorites: number;
  downloads: number;
  downloadBytes: number;
  playlists: number;
}

export async function getLibraryCounts(): Promise<LibraryCounts> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ favorites: number; downloads: number; download_bytes: number | null; playlists: number }>(
    `SELECT
       (SELECT COUNT(*) FROM favorites) AS favorites,
       (SELECT COUNT(*) FROM downloads WHERE status = 'done') AS downloads,
       (SELECT SUM(bytes_done) FROM downloads WHERE status = 'done') AS download_bytes,
       (SELECT COUNT(*) FROM playlists) AS playlists`,
  );
  return {
    favorites: row?.favorites ?? 0,
    downloads: row?.downloads ?? 0,
    downloadBytes: row?.download_bytes ?? 0,
    playlists: row?.playlists ?? 0,
  };
}

/** „Zuletzt gehört“ aus dem Verlauf. */
export async function getRecentlyPlayed(limit = 10): Promise<UnifiedItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<TrackRow>(
    `SELECT t.* FROM history h JOIN tracks t ON t.id = h.track_id
     ORDER BY h.last_played_at DESC LIMIT ?`,
    limit,
  );
  return rows.map(rowToItem);
}

/**
 * Songs aus der eigenen Bibliothek (Favoriten, Playlists, Verlauf), deren Titel oder Künstler
 * `word` enthält – Vorauswahl für die Suchvorschläge (genauer Wortanfang-Abgleich danach in JS).
 */
export async function findLibraryTracks(word: string, limit = 40): Promise<UnifiedItem[]> {
  const db = await getDb();
  const like = `%${word.replace(/[\%_]/g, (c) => `\${c}`)}%`;
  const rows = await db.getAllAsync<TrackRow>(
    `SELECT t.* FROM tracks t
     LEFT JOIN history h ON h.track_id = t.id
     WHERE t.type = 'track'
       AND (t.title LIKE ? ESCAPE '\' OR t.artist LIKE ? ESCAPE '\')
       AND (h.track_id IS NOT NULL
            OR EXISTS (SELECT 1 FROM favorites f WHERE f.track_id = t.id)
            OR EXISTS (SELECT 1 FROM playlist_items p WHERE p.track_id = t.id))
     ORDER BY COALESCE(h.play_count, 0) DESC, t.updated_at DESC
     LIMIT ?`,
    like,
    like,
    limit,
  );
  return rows.map(rowToItem);
}

/** Favoriten, zuletzt gemerkte zuerst. */
export async function getFavoriteTracks(limit = 30): Promise<UnifiedItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<TrackRow>(
    'SELECT t.* FROM favorites f JOIN tracks t ON t.id = f.track_id ORDER BY f.added_at DESC LIMIT ?',
    limit,
  );
  return rows.map(rowToItem);
}
