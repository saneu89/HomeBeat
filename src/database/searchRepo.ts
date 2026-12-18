import { foldText, normalizeQuery } from '@/services/matching';
import type { UnifiedItem } from '@/types/UnifiedItem';

import { getDb } from './db';

/** Letzte Suchen (Plan v9.0, A2). */
export const MAX_RECENT_SEARCHES = 20;

export interface RecentSearch {
  key: string;
  /** Gesuchter Text bzw. Name des Eintrags. */
  query: string;
  /** Angetippter Künstler, Song, Sender usw.; fehlt bei einer Textsuche. */
  item?: UnifiedItem;
}

/** Derselbe Eintrag aus verschiedenen Quellen (Bibliothek, YouTube, Deezer) zählt einmal. */
const itemKey = (i: UnifiedItem) => `${i.type}:${foldText(i.title)}|${foldText(i.artist)}`;

/**
 * Neueste oben, über 20 fällt die älteste weg. Gleicher Text (ohne Groß-/Kleinschreibung; Akzente zählen wie bei der Suche selbst)
 * oder gleicher Eintrag rückt nach oben statt doppelt.
 */
export async function addRecentSearch(search: string | UnifiedItem): Promise<void> {
  const item = typeof search === 'string' ? undefined : search;
  const text = (typeof search === 'string' ? search : search.title).trim().replace(/\s+/g, ' ');
  const key = item ? itemKey(item) : normalizeQuery(text);
  if (!text || !key) return;
  const db = await getDb();
  await db.runAsync(
    // Zeit immer größer als die bisher neueste – zwei Suchen in derselben Millisekunde behalten ihre Reihenfolge.
    `INSERT INTO recent_searches (key, query, item, searched_at)
     VALUES (?, ?, ?, MAX(?, COALESCE((SELECT MAX(searched_at) FROM recent_searches), 0) + 1))
     ON CONFLICT (key) DO UPDATE SET query = excluded.query, item = excluded.item, searched_at = excluded.searched_at`,
    key,
    text,
    item ? JSON.stringify(item) : null,
    Date.now(),
  );
  await db.runAsync(
    'DELETE FROM recent_searches WHERE key NOT IN (SELECT key FROM recent_searches ORDER BY searched_at DESC LIMIT ?)',
    MAX_RECENT_SEARCHES,
  );
}

export async function listRecentSearches(): Promise<RecentSearch[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ key: string; query: string; item: string | null }>('SELECT key, query, item FROM recent_searches ORDER BY searched_at DESC');
  return rows.map(({ item, ...r }) => (item ? { ...r, item: JSON.parse(item) as UnifiedItem } : r));
}

export async function deleteRecentSearch(key: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM recent_searches WHERE key = ?', key);
}

export async function clearRecentSearches(): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM recent_searches');
}

/** „Verlauf löschen“: gehörte und übersprungene Songs, „Kürzlich gehört“ und „Weiterhören“. */
export async function clearHistory(): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM history');
  await db.runAsync('DELETE FROM play_contexts');
  await db.runAsync('DELETE FROM play_positions');
}
