import type { UnifiedItem } from '@/types/UnifiedItem';

import { getDb } from './db';
import { rowToItem, type TrackRow } from './libraryRepo';
import { listPlaylists } from './playlistRepo';

/**
 * Woraus gespielt wurde (Album, Playlist, Künstler, Hörbuch, Podcast) und wie weit: `play_contexts` und
 * `play_positions` aus Migration 8. Der Eintrag steht als JSON darin, weil er nur wieder geöffnet werden muss.
 */

/** Eigene Playlist als Eintrag; geöffnet wird ihre Seite, der Name kommt immer frisch aus `playlists`. */
export const ownPlaylistItem = (id: number, name: string): UnifiedItem => ({
  id: `local:playlist:${id}`,
  type: 'playlist',
  title: name,
  artist: 'Eigene Playlist',
  source: 'local',
  isLive: false,
  isExplicit: false,
});
export const ownPlaylistId = (item: UnifiedItem): number | null => Number(/^local:playlist:(\d+)$/.exec(item.id)?.[1]) || null;

export async function saveContext(context: UnifiedItem): Promise<void> {
  const db = await getDb();
  await db.runAsync('INSERT OR REPLACE INTO play_contexts (id, item, played_at) VALUES (?, ?, ?)', context.id, JSON.stringify(context), Date.now());
}

/** „Kürzlich gehört“, neueste zuerst: Songs aus einem Album, einer Playlist usw. erscheinen als dieser eine Eintrag. */
export async function getRecentItems(limit = 50): Promise<UnifiedItem[]> {
  const db = await getDb();
  const songs = await db.getAllAsync<TrackRow & { last_played_at: number }>(
    `SELECT t.*, h.last_played_at FROM history h JOIN tracks t ON t.id = h.track_id
     WHERE h.context_id IS NULL AND h.play_count > 0 AND (h.hidden_at IS NULL OR h.last_played_at > h.hidden_at) ORDER BY h.last_played_at DESC LIMIT ?`,
    limit,
  );
  const contexts = await db.getAllAsync<{ item: string; played_at: number }>('SELECT item, played_at FROM play_contexts ORDER BY played_at DESC LIMIT ?', limit);
  const playlists = new Map((await listPlaylists()).map((p) => [p.id, p]));
  return [
    ...songs.map((r) => ({ item: rowToItem(r), at: r.last_played_at })),
    ...contexts.flatMap((c) => {
      const item = JSON.parse(c.item) as UnifiedItem;
      const own = ownPlaylistId(item);
      if (!own) return [{ item, at: c.played_at }];
      const p = playlists.get(own);
      // Name und Bild immer frisch aus der Playlist; gelöschte fallen weg.
      return p ? [{ item: { ...item, title: p.name, artworkUrl: p.art.uri, icon: p.art.icon }, at: c.played_at }] : [];
    }),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
    .map((r) => r.item);
}

/** Nur aus „Kürzlich gehört“ nehmen (Verlauf und Empfehlungen bleiben); nach dem nächsten Hören steht der Eintrag wieder da. */
export async function hideRecent(item: UnifiedItem): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM play_contexts WHERE id = ?', item.id);
  await db.runAsync('UPDATE history SET hidden_at = ? WHERE track_id = ?', Date.now(), item.id);
}

export interface StartedItem {
  item: UnifiedItem;
  /** Hörbuch oder Podcast, zu dem die Folge gehört. */
  context?: UnifiedItem;
  positionSec: number;
  durationSec: number;
}

export async function savePosition(id: string, positionSec: number, durationSec: number, context?: UnifiedItem): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    // Ohne Zugehörigkeit (z. B. aus „Weiterhören“ im Auto gestartet) bleibt die bisherige, sonst zählte jedes Kapitel einzeln.
    `INSERT OR REPLACE INTO play_positions (track_id, position_sec, duration_sec, context, updated_at)
     VALUES (?, ?, ?, COALESCE(?, (SELECT context FROM play_positions WHERE track_id = ?)), ?)`,
    id,
    positionSec,
    durationSec,
    context ? JSON.stringify(context) : null,
    id,
    Date.now(),
  );
}

export async function getPosition(id: string): Promise<number | undefined> {
  const db = await getDb();
  return (await db.getFirstAsync<{ position_sec: number }>('SELECT position_sec FROM play_positions WHERE track_id = ?', id))?.position_sec;
}

export async function deletePosition(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM play_positions WHERE track_id = ?', id);
}

/** Aus „Weiterhören“ nehmen: die gemerkte Stelle, beim Hörbuch die aller Kapitel (sonst rückt das nächste nach). Liefert die Song-IDs. */
export async function forgetStarted({ item, context }: Pick<StartedItem, 'item' | 'context'>): Promise<string[]> {
  const db = await getDb();
  const book = context?.type === 'audiobook' ? context.id : undefined;
  const rows = await db.getAllAsync<{ track_id: string; context: string | null }>('SELECT track_id, context FROM play_positions');
  const ids = rows
    .filter((r) => r.track_id === item.id || (!!book && !!r.context && (JSON.parse(r.context) as UnifiedItem).id === book))
    .map((r) => r.track_id);
  if (ids.length) await db.runAsync(`DELETE FROM play_positions WHERE track_id IN (${ids.map(() => '?').join(', ')})`, ...ids);
  return ids;
}

/** „Weiterhören“: angefangene Folgen und Kapitel, zuletzt gehörte zuerst; je Hörbuch nur die neueste Stelle. */
export async function getStartedItems(limit = 50): Promise<StartedItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<TrackRow & { position_sec: number; p_duration: number; context: string | null }>(
    `SELECT t.*, p.position_sec, p.duration_sec AS p_duration, p.context FROM play_positions p JOIN tracks t ON t.id = p.track_id
     ORDER BY p.updated_at DESC, p.rowid DESC`,
  );
  const books = new Set<string>();
  return rows
    .map((r) => ({
      item: rowToItem(r),
      context: r.context ? (JSON.parse(r.context) as UnifiedItem) : undefined,
      positionSec: r.position_sec,
      durationSec: r.p_duration,
    }))
    .filter(({ context }) => context?.type !== 'audiobook' || (!books.has(context.id) && !!books.add(context.id)))
    .slice(0, limit);
}
