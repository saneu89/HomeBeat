import type { UnifiedItem } from '@/types/UnifiedItem';

import { getDb, transaction } from './db';
import { rowToItem, type TrackRow } from './libraryRepo';
import { upsertTrack } from './trackRepo';

/** Eigene Playlists (Tabellen `playlists` / `playlist_items` aus Migration 1). */
export interface PlaylistSummary {
  id: number;
  name: string;
  icon: string;
  songCount: number;
  /** Herunterladbare Songs (wie `canDownload`: keine eigenen Dateien, nichts Live, mit Quelle). */
  downloadable: number;
  /** Davon fertig heruntergeladen bzw. gerade in der Warteschlange. */
  offline: number;
  saving: number;
}

/** Ein Eintrag einer Playlist; `entryId` = Zeile in playlist_items. */
export interface PlaylistEntry {
  entryId: number;
  item: UnifiedItem;
}

export const PLAYLIST_ICONS = ['🎶', '🚗', '🔥', '🏡', '🎉'] as const;

/** Eine Abfrage für alle Playlists, auch für die Offline-Zahlen (v9.3, Block 4). */
const DOWNLOADABLE = `(t.source <> 'local' AND t.is_live = 0 AND t.type IN ('track', 'mix', 'podcast_episode') AND COALESCE(t.unresolved, 0) = 0)`;
const summarySql = (where = '') => `SELECT p.id, p.name, p.icon, COUNT(i.id) AS songCount,
    COALESCE(SUM(${DOWNLOADABLE}), 0) AS downloadable,
    COALESCE(SUM(${DOWNLOADABLE} AND d.status = 'done'), 0) AS offline,
    COALESCE(SUM(${DOWNLOADABLE} AND d.status IN ('queued', 'downloading', 'paused')), 0) AS saving
  FROM playlists p
  LEFT JOIN playlist_items i ON i.playlist_id = p.id
  LEFT JOIN tracks t ON t.id = i.track_id
  LEFT JOIN downloads d ON d.track_id = i.track_id
  ${where} GROUP BY p.id`;

/** Neueste zuerst – eine neue Playlist steht sofort oben. */
export async function listPlaylists(): Promise<PlaylistSummary[]> {
  const db = await getDb();
  return db.getAllAsync<PlaylistSummary>(`${summarySql()} ORDER BY p.created_at DESC, p.id DESC`);
}

export async function getPlaylist(id: number): Promise<PlaylistSummary | null> {
  const db = await getDb();
  return db.getFirstAsync<PlaylistSummary>(summarySql('WHERE p.id = ?'), id);
}

export async function getPlaylistEntries(id: number): Promise<PlaylistEntry[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<TrackRow & { entry_id: number }>(
    `SELECT t.*, i.id AS entry_id FROM playlist_items i JOIN tracks t ON t.id = i.track_id
     WHERE i.playlist_id = ? ORDER BY i.position, i.id`,
    id,
  );
  return rows.map((r) => ({ entryId: r.entry_id, item: rowToItem(r) }));
}

/** „Meine Playlist #<n>“ mit der ersten noch freien Nummer ab Anzahl + 1. */
export async function defaultPlaylistName(): Promise<string> {
  const db = await getDb();
  const names = new Set((await db.getAllAsync<{ name: string }>('SELECT name FROM playlists')).map((r) => r.name));
  let n = names.size + 1;
  while (names.has(`Meine Playlist #${n}`)) n++;
  return `Meine Playlist #${n}`;
}

/** Legt eine Playlist an; leerer Name → „Meine Playlist #<n>“. */
export async function createPlaylist(name: string, icon: string, items: UnifiedItem[] = []): Promise<PlaylistSummary> {
  const db = await getDb();
  const finalName = name.trim() || (await defaultPlaylistName());
  const now = Date.now();
  const res = await db.runAsync(
    'INSERT INTO playlists (name, icon, created_at, updated_at) VALUES (?, ?, ?, ?)',
    finalName,
    icon,
    now,
    now,
  );
  const id = res.lastInsertRowId;
  await addToPlaylist(id, items);
  return (await getPlaylist(id))!;
}

/** Hängt Songs ans Ende an; schon enthaltene werden übersprungen. Liefert die Zahl der neu hinzugefügten. */
export async function addToPlaylist(id: number, items: UnifiedItem[]): Promise<number> {
  if (items.length === 0) return 0;
  return transaction(() => appendToPlaylist(id, items));
}

/** Wie addToPlaylist, aber für Aufrufer mit eigener Transaktion (SQLite kennt keine verschachtelten). */
export async function appendToPlaylist(id: number, items: UnifiedItem[]): Promise<number> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ track_id: string; position: number }>('SELECT track_id, position FROM playlist_items WHERE playlist_id = ?', id);
  const known = new Set(rows.map((r) => r.track_id));
  let pos = rows.reduce((max, r) => Math.max(max, r.position), -1) + 1;
  let added = 0;
  const now = Date.now();
  for (const item of items) {
    await upsertTrack(item);
    if (known.has(item.id)) continue;
    known.add(item.id);
    await db.runAsync('INSERT INTO playlist_items (playlist_id, track_id, position, added_at) VALUES (?, ?, ?, ?)', id, item.id, pos++, now);
    added++;
  }
  await db.runAsync('UPDATE playlists SET updated_at = ? WHERE id = ?', now, id);
  return added;
}

/** Neue Reihenfolge speichern (`entryIds` = alle Einträge der Playlist). */
export async function setPlaylistOrder(entryIds: number[]): Promise<void> {
  const db = await getDb();
  // Ein einziger Befehl: auch bei tausend Songs sofort und ganz oder gar nicht.
  await db.runAsync(
    'UPDATE playlist_items SET position = j.key FROM json_each(?) j WHERE playlist_items.id = j.value',
    JSON.stringify(entryIds),
  );
}

export async function removeFromPlaylist(entryId: number): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM playlist_items WHERE id = ?', entryId);
}

export async function renamePlaylist(id: number, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Der Name darf nicht leer sein.');
  const db = await getDb();
  await db.runAsync('UPDATE playlists SET name = ?, updated_at = ? WHERE id = ?', trimmed, Date.now(), id);
}

/** Löscht die Playlist samt Einträgen (ON DELETE CASCADE); die Songs selbst bleiben in Favoriten/Verlauf. */
export async function deletePlaylist(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM playlists WHERE id = ?', id);
}
