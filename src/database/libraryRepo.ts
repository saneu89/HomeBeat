import { foldText } from '@/services/matching';
import type { ItemType, SourceId, UnifiedItem } from '@/types/UnifiedItem';

import { getDb, transaction } from './db';
import { RECENT_MS } from './recognizedRepo';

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
  unresolved: number;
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
    unresolved: row.unresolved === 1 || undefined,
  };
}

export interface LibraryCounts {
  favorites: number;
  stations: number;
  artists: number;
  downloads: number;
  downloadBytes: number;
  playlists: number;
  /** Liste „Erkannt“ der Songerkennung, nur die letzten 24 Stunden. */
  recognized: number;
}

export async function getLibraryCounts(): Promise<LibraryCounts> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ favorites: number; stations: number; artists: number; downloads: number; download_bytes: number | null; playlists: number; recognized: number }>(
    `SELECT
       (SELECT COUNT(*) FROM favorites) AS favorites,
       (SELECT COUNT(*) FROM favorite_stations) AS stations,
       (SELECT COUNT(*) FROM followed_artists) AS artists,
       (SELECT COUNT(*) FROM downloads WHERE status = 'done') AS downloads,
       (SELECT SUM(bytes_done) FROM downloads WHERE status = 'done') AS download_bytes,
       (SELECT COUNT(*) FROM playlists) AS playlists,
       (SELECT COUNT(*) FROM recognized WHERE recognized_at >= ?) AS recognized`,
    Date.now() - RECENT_MS,
  );
  return {
    favorites: row?.favorites ?? 0,
    stations: row?.stations ?? 0,
    artists: row?.artists ?? 0,
    downloads: row?.downloads ?? 0,
    downloadBytes: row?.download_bytes ?? 0,
    playlists: row?.playlists ?? 0,
    recognized: row?.recognized ?? 0,
  };
}

/** IDs der zuletzt gehörten Radiosender, neueste zuerst. */
export async function getRecentStationIds(limit = 50): Promise<string[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ id: string }>(
    `SELECT t.id FROM history h JOIN tracks t ON t.id = h.track_id
     WHERE t.type = 'station' AND h.play_count > 0 ORDER BY h.last_played_at DESC LIMIT ?`,
    limit,
  );
  return rows.map((r) => r.id);
}

export interface PlayedSong {
  item: UnifiedItem;
  /** Gehört minus übersprungen (Überspringen zählt beim Start schon als gehört). */
  plays: number;
  lastPlayedAt: number;
}

/** Alle wirklich gehörten Songs, meistgehörte zuerst – Grundlage der persönlichen Kacheln. */
export async function getPlayedSongs(): Promise<PlayedSong[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<TrackRow & { plays: number; last_played_at: number }>(
    `SELECT * FROM (SELECT t.*, h.play_count - h.skip_count - h.reset_plays AS plays, h.last_played_at
       FROM history h JOIN tracks t ON t.id = h.track_id WHERE t.type = 'track')
     WHERE plays > 0 ORDER BY plays DESC, last_played_at DESC`,
  );
  return rows.map((r) => ({ item: rowToItem(r), plays: r.plays, lastPlayedAt: r.last_played_at }));
}

/** „Empfehlungen zurücksetzen“: Bisher Gehörtes zählt nicht mehr, der Verlauf selbst bleibt. */
export async function resetRecommendationPlays(): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE history SET reset_plays = play_count - skip_count');
}

/** Songs aller eigenen Playlists, jeder einmal. */
export async function getPlaylistSongs(): Promise<UnifiedItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<TrackRow>('SELECT * FROM tracks WHERE id IN (SELECT track_id FROM playlist_items)');
  return rows.map(rowToItem);
}

/** Zuletzt gehörte Einträge aus dem Verlauf. */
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
 * Verglichen wird in JS: SQLite-LIKE unterscheidet „Ä“ und „ä“ und kennt keine Akzente.
 * shortcut: liest je Anfrage die ganze Bibliothek, ab einigen zehntausend Songs eine gefaltete Suchspalte anlegen.
 */
export async function findLibraryTracks(word: string, limit = 40): Promise<UnifiedItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<TrackRow>(
    `SELECT t.* FROM tracks t
     LEFT JOIN history h ON h.track_id = t.id
     WHERE t.type = 'track'
       AND (h.track_id IS NOT NULL
            OR EXISTS (SELECT 1 FROM favorites f WHERE f.track_id = t.id)
            OR EXISTS (SELECT 1 FROM playlist_items p WHERE p.track_id = t.id))
     ORDER BY COALESCE(h.play_count, 0) DESC, t.updated_at DESC`,
  );
  const wanted = foldText(word);
  return rows
    .filter((r) => foldText(r.title).includes(wanted) || foldText(r.artist).includes(wanted))
    .slice(0, limit)
    .map(rowToItem);
}

/** Favoriten (Songs, Alben, Playlists …), zuletzt gemerkte zuerst; ohne `limit` alle. */
export async function getFavoriteTracks(limit = -1): Promise<UnifiedItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<TrackRow>(
    'SELECT t.* FROM favorites f JOIN tracks t ON t.id = f.track_id ORDER BY f.added_at DESC LIMIT ?',
    limit,
  );
  return rows.map(rowToItem);
}

/** Lieblingssender in eigener Reihenfolge. */
export async function getFavoriteStations(): Promise<UnifiedItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<TrackRow & { stream_url: string | null }>(
    'SELECT t.*, f.stream_url FROM favorite_stations f JOIN tracks t ON t.id = f.track_id ORDER BY f.position, f.added_at',
  );
  return rows.map((r) => ({ ...rowToItem(r), streamUrl: r.stream_url ?? undefined }));
}

/** Neue Reihenfolge der Lieblingssender speichern. */
export async function setFavoriteStationOrder(ids: string[]): Promise<void> {
  const db = await getDb();
  await transaction(async () => {
    for (const [position, id] of ids.entries()) {
      await db.runAsync('UPDATE favorite_stations SET position = ? WHERE track_id = ?', position, id);
    }
  });
}
