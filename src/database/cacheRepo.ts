import { getDb } from './db';

export async function readCache<T>(key: string): Promise<{ value: T; fetchedAt: number } | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string; fetched_at: number }>(
    'SELECT value, fetched_at FROM content_cache WHERE cache_key = ?',
    key,
  );
  return row ? { value: JSON.parse(row.value) as T, fetchedAt: row.fetched_at } : null;
}

export async function writeCache(key: string, value: unknown): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'INSERT OR REPLACE INTO content_cache (cache_key, value, fetched_at) VALUES (?, ?, ?)',
    key,
    JSON.stringify(value),
    Date.now(),
  );
}

/** „Cache leeren“: Entdecken-Kacheln und Senderlisten werden beim nächsten Öffnen neu geladen. */
export async function clearContentCache(): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM content_cache');
}

/** Alte Einträge mit diesem Schlüsselanfang löschen. */
export async function pruneCache(prefix: string, olderThan: number): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM content_cache WHERE substr(cache_key, 1, ?) = ? AND fetched_at < ?', prefix.length, prefix, olderThan);
}
