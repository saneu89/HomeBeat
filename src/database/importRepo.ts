import type { UnifiedItem } from '@/types/UnifiedItem';

import { getDb, transaction } from './db';
import { rowToItem, type TrackRow } from './libraryRepo';
import { upsertTrack } from './trackRepo';

/** Importierte Songs (Quelle „import“) in Playlists und Favoriten, bis ihnen eine echte Quelle zugeordnet ist. */

const IN_LIBRARY = `t.source = 'import' AND (EXISTS (SELECT 1 FROM playlist_items p WHERE p.track_id = t.id)
  OR EXISTS (SELECT 1 FROM favorites f WHERE f.track_id = t.id))`;

/** Merkt Songs als Favoriten; `items` in Anzeigereihenfolge. Schon vorhandene bleiben, wie sie sind. */
export async function addFavorites(items: UnifiedItem[]): Promise<void> {
  const db = await getDb();
  const now = Date.now();
  await transaction(async () => {
    for (const [i, item] of items.entries()) {
      await upsertTrack(item);
      await db.runAsync('INSERT OR IGNORE INTO favorites (track_id, added_at) VALUES (?, ?)', item.id, now - i);
    }
  });
}

/** Nächster Song, für den noch keine Quelle gesucht wurde. */
export async function nextUnmatched(): Promise<UnifiedItem | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<TrackRow>(`SELECT t.* FROM tracks t WHERE t.unresolved = 0 AND ${IN_LIBRARY} LIMIT 1`);
  return row && rowToItem(row);
}

export async function markUnresolved(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE tracks SET unresolved = 1 WHERE id = ?', id);
}

/** Alle ohne Quelle erneut suchen lassen. */
export async function retryUnresolved(): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE tracks SET unresolved = 0 WHERE source = 'import'");
}

/** Ersetzt einen importierten Song überall durch den gefundenen; Platz und Datum bleiben. */
export async function replaceTrack(oldId: string, found: UnifiedItem): Promise<void> {
  const db = await getDb();
  await transaction(async () => {
    await upsertTrack(found);
    // Steht die gefundene Aufnahme schon in der Playlist (z. B. „Song“ und „Song – Remastered“), reicht ein Eintrag.
    await db.runAsync(
      'DELETE FROM playlist_items WHERE track_id = ? AND playlist_id IN (SELECT playlist_id FROM playlist_items WHERE track_id = ?)',
      oldId,
      found.id,
    );
    await db.runAsync('UPDATE playlist_items SET track_id = ? WHERE track_id = ?', found.id, oldId);
    for (const table of ['favorites', 'history', 'downloads', 'play_cache', 'play_positions']) {
      // Steht der gefundene Song dort schon, bleibt dessen Eintrag.
      await db.runAsync(`UPDATE OR IGNORE ${table} SET track_id = ? WHERE track_id = ?`, found.id, oldId);
      await db.runAsync(`DELETE FROM ${table} WHERE track_id = ?`, oldId);
    }
    await db.runAsync('DELETE FROM tracks WHERE id = ?', oldId);
  });
}
