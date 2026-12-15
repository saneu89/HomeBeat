import { DISCOVER, type DiscoverSource, type DiscoverTile } from '@/config/discover';
import { pruneCache, readCache, writeCache } from '@/database/cacheRepo';
import { getProvider } from '@/providers';
import { deezerPlaylistTracks } from '@/providers/deezer';
import type { UnifiedItem } from '@/types/UnifiedItem';

import { getPersonalItems } from './personalTiles';
import { allowedItems } from './playbackSettings';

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

/** Mehrere Suchbegriffe, Treffer reihum gemischt; einzelne Ausfälle fallen weg. */
async function searchMixed(source: Extract<DiscoverSource, { kind: 'search' }>): Promise<UnifiedItem[]> {
  const provider = getProvider(source.provider);
  if (!provider) return [];
  const results = await Promise.allSettled(source.queries.map((q) => provider.search(q, { types: ['track'] })));
  const lists = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  const failed = results.find((r) => r.status === 'rejected');
  if (lists.length === 0 && failed) throw failed.reason;
  const longest = Math.max(0, ...lists.map((l) => l.length));
  return Array.from({ length: longest }, (_, i) => lists.flatMap((l) => l[i] ?? [])).flat();
}

async function itemsOf(source: DiscoverSource, limit: number): Promise<UnifiedItem[]> {
  if (source.provider === 'personal') return getPersonalItems(source.kind, limit);
  if (source.provider === 'deezer') return deezerPlaylistTracks(source.id, limit);
  if (source.kind === 'search') return searchMixed(source);
  return (await getProvider(source.provider)?.getDiscoverTracks?.(source, limit)) ?? [];
}

async function fetchTile(tile: DiscoverTile): Promise<UnifiedItem[]> {
  let lastError: unknown = new Error('Keine Songs gefunden.');
  for (const source of tile.sources) {
    try {
      const items = await itemsOf(source, tile.limit);
      const unique = [...new Map(items.map((i) => [i.id, i])).values()].slice(0, tile.limit);
      // Persönliche Kacheln dürfen leer sein (zu wenig Verlauf) – dann bleiben sie unsichtbar.
      if (unique.length > 0 || source.provider === 'personal') return unique;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}

async function load(tile: DiscoverTile): Promise<UnifiedItem[]> {
  const ttlMs = (tile.ttlHours ?? DISCOVER.find((s) => s.tiles.includes(tile))?.ttlHours ?? 24) * 3_600_000;
  const key = `discover:${tile.id}`;
  const cached = await readCache<UnifiedItem[]>(key).catch(() => null);
  if (cached && cached.value.length > 0 && Date.now() - cached.fetchedAt < ttlMs) return cached.value;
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
  return p.then(allowedItems);
}

const PERSONAL = DISCOVER.filter((s) => s.personal).flatMap((s) => s.tiles);
const PERSONAL_CHECK_MS = 10 * 60_000;
let personal: { at: number; ready: ReadonlySet<string> } = { at: 0, ready: new Set() };

/** Nach „Verlauf löschen“ und „Empfehlungen zurücksetzen“: „Für dich“ neu berechnen. */
export async function forgetPersonalTiles(): Promise<void> {
  personal = { at: 0, ready: new Set() };
  for (const t of PERSONAL) await pruneCache(`discover:${t.id}`, Date.now() + 1);
}

/** IDs der persönlichen Kacheln mit genug Inhalt; höchstens alle zehn Minuten neu geprüft. */
export async function readyPersonalTiles(): Promise<ReadonlySet<string>> {
  if (Date.now() - personal.at < PERSONAL_CHECK_MS) return personal.ready;
  const filled = await Promise.all(PERSONAL.map((t) => loadDiscoverTile(t).then((items) => items.length > 0, () => false)));
  personal = { at: Date.now(), ready: new Set(PERSONAL.filter((_, i) => filled[i]).map((t) => t.id)) };
  return personal.ready;
}
