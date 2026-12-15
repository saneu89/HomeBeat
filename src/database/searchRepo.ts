import { normalizeQuery } from '@/services/matching';

import { getDb } from './db';

/** Letzte Suchen (Plan v9.0, A2). */
export const MAX_RECENT_SEARCHES = 20;

export interface RecentSearch {
  key: string;
  query: string;
}

/** Neueste oben; gleicher Begriff (ohne Groß-/Kleinschreibung; Akzente zählen wie bei der Suche selbst) rückt nach oben, über 20 fällt die älteste weg. */
export async function addRecentSearch(query: string): Promise<void> {
  const text = query.trim().replace(/\s+/g, ' ');
  const key = normalizeQuery(text);
  if (!key) return;
  const db = await getDb();
  await db.runAsync(
    // Zeit immer größer als die bisher neueste – zwei Suchen in derselben Millisekunde behalten ihre Reihenfolge.
    `INSERT INTO recent_searches (key, query, searched_at)
     VALUES (?, ?, MAX(?, COALESCE((SELECT MAX(searched_at) FROM recent_searches), 0) + 1))
     ON CONFLICT (key) DO UPDATE SET query = excluded.query, searched_at = excluded.searched_at`,
    key,
    text,
    Date.now(),
  );
  await db.runAsync(
    'DELETE FROM recent_searches WHERE key NOT IN (SELECT key FROM recent_searches ORDER BY searched_at DESC LIMIT ?)',
    MAX_RECENT_SEARCHES,
  );
}

export async function listRecentSearches(): Promise<RecentSearch[]> {
  const db = await getDb();
  return db.getAllAsync<RecentSearch>('SELECT key, query FROM recent_searches ORDER BY searched_at DESC');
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
