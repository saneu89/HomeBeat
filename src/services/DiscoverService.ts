import { DISCOVER, type DiscoverTile } from '@/config/discover';
import { readCache, writeCache } from '@/database/cacheRepo';
import { getProvider } from '@/providers';
import { deezerPlaylistTracks } from '@/providers/deezer';
import type { UnifiedItem } from '@/types/UnifiedItem';

/** Inhalte der Entdecken-Kacheln: Zwischenspeicher (SQLite) → Quellen der Reihe nach → notfalls veralteter Zwischenspeicher. */

const MAX_PARALLEL = 3;
let running = 0;
const waiting: (() => void)[] = [];

/** Beim Öffnen des Such-Tabs laden mehrere Kacheln gleichzeitig – höchstens drei Abrufe nebeneinander. */
async function limited<T>(run: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve));
  else running++;
  try {
    return await run();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

async function fetchTile(tile: DiscoverTile): Promise<UnifiedItem[]> {
  let lastError: unknown = new Error('Keine Songs gefunden.');
  for (const source of tile.sources) {
    try {
      const items =
        source.provider === 'deezer'
          ? await deezerPlaylistTracks(source.id, tile.limit)
          : ((await getProvider(source.provider)?.getDiscoverTracks?.(source, tile.limit)) ?? []);
      const unique = [...new Map(items.map((i) => [i.id, i])).values()].slice(0, tile.limit);
      if (unique.length > 0) return unique;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}

async function load(tile: DiscoverTile): Promise<UnifiedItem[]> {
  const ttlMs = (DISCOVER.find((s) => s.tiles.includes(tile))?.ttlHours ?? 24) * 3_600_000;
  const key = `discover:${tile.id}`;
  const cached = await readCache<UnifiedItem[]>(key).catch(() => null);
  if (cached && Date.now() - cached.fetchedAt < ttlMs) return cached.value;
  try {
    const items = await limited(() => fetchTile(tile));
    await writeCache(key, items).catch(() => undefined);
    return items;
  } catch (e) {
    if (cached) return cached.value;
    throw e;
  }
}

const inFlight = new Map<string, Promise<UnifiedItem[]>>();

export function loadDiscoverTile(tile: DiscoverTile): Promise<UnifiedItem[]> {
  let p = inFlight.get(tile.id);
  if (!p) {
    p = load(tile).finally(() => inFlight.delete(tile.id));
    inFlight.set(tile.id, p);
  }
  return p;
}
