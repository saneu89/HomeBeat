import { RADIO_COUNTRIES, type StationOrder } from '@/config/radio';
import { pruneCache, readCache, writeCache } from '@/database/cacheRepo';
import { foldText, normalizeQuery } from '@/services/matching';
import { fetchJson, fetchWithTimeout } from '@/services/streams/fetchUtils';
import { makeItemId, parseItemId, type UnifiedItem } from '@/types/UnifiedItem';
import { sortByName, type NameOrder } from '@/utils/sortName';

import type { MusicProvider } from './MusicProvider';

/**
 * Radio Browser – offenes Senderverzeichnis ohne Schlüssel (https://api.radio-browser.info).
 * `all.api…` zeigt per DNS immer auf erreichbare Server; die Doku wünscht einen User-Agent – bewusst neutral, ohne App-Namen.
 */
const HOST = 'https://all.api.radio-browser.info';
const API = `${HOST}/json`;
const HEADERS = { 'User-Agent': 'radio-client/1.0' };
const PAGE = 50;

export interface StationFilter {
  /** Suchtext im Sendernamen. */
  name: string;
  /** Ländercode, leer = alle Länder. */
  country: string;
  /** Schlagwörter (mindestens eines muss passen), leer = alle Genres. */
  tags: string[];
  /** Sprache wie im Verzeichnis (englisch, klein), leer = alle. */
  language: string;
  /** Nur die meistgehörten Sender der übrigen Auswahl. */
  popular: boolean;
  /** Ab 128 kbps. */
  highQuality: boolean;
  favoritesOnly: boolean;
}

export const NO_FILTER: StationFilter = {
  name: '', country: '', tags: [], language: '', popular: false, highQuality: false, favoritesOnly: false,
};

/** „Beliebt“ = so viele der meistgehörten Sender. */
const POPULAR_COUNT = 200;
const HIGH_QUALITY_KBPS = 128;

export interface Station {
  stationuuid: string;
  name: string;
  url_resolved: string;
  favicon: string;
  tags: string;
  country: string;
  countrycode: string;
  language: string;
  codec: string;
  bitrate: number;
  hls: number;
  votes: number;
  clickcount: number;
  lastcheckok: number;
  ssl_error: number;
}

/** Der Dienst antwortet vereinzelt mit 502 – einmal wiederholen. */
function withRetry<T>(load: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  return load().catch((e: unknown) => {
    signal?.throwIfAborted();
    if (e instanceof Error && /^HTTP 5/.test(e.message)) return load();
    throw e;
  });
}

const get = <T>(path: string, signal?: AbortSignal): Promise<T> =>
  withRetry(() => fetchJson<T>(`${API}/${path}`, { headers: HEADERS, timeoutMs: 15_000, signal }), signal);

const getM3u = (path: string): Promise<string> =>
  withRetry(async () => {
    const res = await fetchWithTimeout(`${HOST}/m3u/${path}`, { headers: HEADERS, timeoutMs: 60_000 });
    if (!res.ok) throw new Error(`HTTP ${res.status} bei ${new URL(HOST).host}`);
    const text = await res.text();
    if (!text.startsWith('#EXTM3U')) throw new Error('Senderliste unlesbar');
    return text;
  });

const isWorking = (s: Station) => s.lastcheckok === 1 && !s.ssl_error && /^https?:/.test(s.url_resolved);

/** Gleicher Sender in mehreren Einträgen: Name ohne Bitrate/Codec („SWR3 | 48k aac“ = „SWR3“) + Land. */
export function stationKey(s: Pick<Station, 'name' | 'countrycode'>): string {
  const name = foldText(s.name)
    .replace(/\b\d{2,3}\s*(kbps|kbit\/s|kbit|kb\/s|kb|k)\b/g, ' ')
    .replace(/\b(\d{2,3}\s*)?(mp3|aac|ogg|opus|hls|flac)(\s*\d{2,3})?\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return `${name || foldText(s.name)}|${s.countrycode}`;
}

/** Defekte und doppelte Sender entfernen; unter Doppelten einer Seite bleibt der mit den meisten Stimmen. `seen` gilt seitenübergreifend. */
export function cleanStations(page: Station[], seen: Set<string>): Station[] {
  const best = new Map<string, Station>();
  for (const s of page) {
    const key = stationKey(s);
    if (!isWorking(s) || seen.has(key) || seen.has(s.url_resolved)) continue;
    const other = best.get(key);
    if (other && s.votes <= other.votes) continue;
    best.delete(key); // der bessere Eintrag rückt an seine eigene Stelle, sonst stimmt die Reihenfolge nicht mehr
    best.set(key, s);
  }
  const out: Station[] = [];
  for (const [key, s] of best) {
    if (seen.has(s.url_resolved)) continue;
    seen.add(key).add(s.url_resolved);
    out.push(s);
  }
  return out;
}

export function toItem(s: Station): UnifiedItem {
  const tags = s.tags.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 2).map((t) => t.charAt(0).toUpperCase() + t.slice(1));
  return {
    id: makeItemId('radiobrowser', s.stationuuid),
    type: 'station',
    source: 'radiobrowser',
    title: s.name.trim(),
    artist: tags.join(' & ') || 'Live-Radio',
    album: RADIO_COUNTRIES.find((c) => c.code && c.code === s.countrycode)?.label ?? (s.country || undefined),
    artworkUrl: /^https:/.test(s.favicon) && !/\.(ico|svg)(\?|$)/i.test(s.favicon) ? s.favicon : undefined,
    isLive: true,
    isExplicit: false,
    bitrateKbps: s.bitrate || undefined,
    codec: s.codec && !/unknown/i.test(s.codec) ? s.codec : undefined,
    streamUrl: s.url_resolved,
  };
}

const searchPath = (f: StationFilter, tag: string, order: 'name' | 'popular', limit: number, offset: number) =>
  `stations/search?hidebroken=true&limit=${limit}&offset=${offset}` +
  `&order=${order === 'popular' ? 'clickcount' : 'name'}&reverse=${order !== 'name'}` +
  (f.country ? `&countrycode=${f.country}` : '') +
  (tag ? `&tag=${encodeURIComponent(tag)}` : '') +
  (f.language ? `&language=${encodeURIComponent(f.language)}` : '') +
  (f.highQuality ? `&bitrateMin=${HIGH_QUALITY_KBPS}` : '') +
  (f.name.trim() ? `&name=${encodeURIComponent(normalizeQuery(f.name))}` : '');

/** Dieselbe Auswahl am Gerät (für Lieblingssender und zuletzt gehörte, die per UUID geladen werden). */
export const matchesFilter = (s: Station, f: StationFilter) =>
  (!f.country || s.countrycode === f.country) &&
  (f.tags.length === 0 || f.tags.some((t) => s.tags.includes(t))) &&
  (!f.language || s.language.includes(f.language)) &&
  (!f.highQuality || s.bitrate >= HIGH_QUALITY_KBPS) &&
  foldText(s.name).includes(foldText(f.name));

async function byUuid(ids: string[], signal?: AbortSignal): Promise<Station[]> {
  const out: Station[] = [];
  // In Blöcken, damit die Adresse nicht zu lang wird.
  for (let i = 0; i < ids.length; i += 100) {
    out.push(...(await get<Station[]>(`stations/byuuid?uuids=${ids.slice(i, i + 100).join(',')}`, signal)));
  }
  return out;
}

/** Kennung und Name aller passenden Sender, 0–Z sortiert. */
type NameIndex = [uuid: string, name: string][];
const INDEX_KEY = 'radioindex:';
const INDEX_TTL_MS = 24 * 3_600_000;
const INDEX_KEEP_MS = 7 * INDEX_TTL_MS;

/**
 * Der Server sortiert nach Zeichencode: Leer- und Sonderzeichen zuerst, „10“ vor „2“, „(Radio) Bob“ nicht unter R.
 * Seitenweise lässt sich das nicht berichtigen, ohne dass Sender beim Nachladen nach oben springen. Deshalb kommt die
 * Namensliste einmal ganz (als M3U, rund 150 Byte je Sender; Deutschland 1 MB, alle Länder 9 MB) und wird am Gerät sortiert.
 */
async function loadNameIndex(filter: StationFilter): Promise<NameIndex> {
  const tags = filter.tags.length > 0 ? filter.tags : [''];
  const paths = tags.map((t) => searchPath(filter, t, 'name', 200_000, 0));
  const key = INDEX_KEY + paths.join('|');
  const cached = await readCache<NameIndex>(key).catch(() => null);
  if (cached && Date.now() - cached.fetchedAt < INDEX_TTL_MS) return cached.value;
  try {
    const stations = new Map<string, string>();
    for (const list of await Promise.all(paths.map(getM3u))) {
      for (const [, uuid, name] of list.matchAll(/^#RADIOBROWSERUUID:(\S+)\r?\n#EXTINF:[^,\n]*,(.*)$/gm)) stations.set(uuid, name);
    }
    const index: NameIndex = sortByName([...stations], 'name', ([, name]) => name);
    // Suchtexte wechseln ständig und treffen wenige Sender – nicht aufheben.
    if (index.length > 0 && !filter.name.trim()) {
      await pruneCache(INDEX_KEY, Date.now() - INDEX_KEEP_MS).catch(() => undefined);
      await writeCache(key, index).catch(() => undefined);
    }
    return index;
  } catch (e) {
    if (cached) return cached.value;
    throw e;
  }
}

/** Liefert je Aufruf eine Seite, null = Ende. Nach einem Fehler holt der nächste Aufruf dieselbe Seite erneut. */
type Source = () => Promise<Station[] | null>;

/** Alle passenden Sender 0–Z bzw. Z–0, Einzelheiten seitenweise. */
function byName(filter: StationFilter, order: NameOrder): Source {
  let index: NameIndex | null = null;
  let offset = 0;
  return async () => {
    if (!index) {
      const sorted = await loadNameIndex(filter);
      index = order === 'name' ? sorted : [...sorted].reverse();
    }
    const ids = index.slice(offset, offset + PAGE).map(([uuid]) => uuid);
    if (ids.length === 0) return null;
    const found = new Map((await byUuid(ids)).map((s) => [s.stationuuid, s]));
    offset += PAGE;
    return ids.map((id) => found.get(id)).filter((s): s is Station => !!s);
  };
}

const byClicks = (a: Station, b: Station) => b.clickcount - a.clickcount;

/** Meistgehörte Sender eines Schlagworts ('' = alle) seitenweise vom Server. */
function byPopularity(filter: StationFilter, tag: string): Source {
  let offset = 0;
  let done = false;
  return async () => {
    if (done) return null;
    const page = await get<Station[]>(searchPath(filter, tag, 'popular', PAGE, offset));
    offset += page.length;
    done = page.length < PAGE;
    return page;
  };
}

/** Mehrere Schlagwörter (ODER) kann der Server nicht: je Schlagwort eine sortierte Abfrage, hier zu einer Liste gemischt. */
function mergeSources(sources: Source[]): Source {
  const heads = sources.map((next) => ({ next, buffer: [] as Station[], done: false }));
  return async () => {
    const empty = heads.filter((h) => !h.done && h.buffer.length === 0);
    const results = await Promise.allSettled(
      empty.map(async (h) => {
        while (!h.done && h.buffer.length === 0) {
          const page = await h.next();
          if (page) h.buffer = page;
          else h.done = true;
        }
      }),
    );
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
    if (heads.every((h) => h.done && h.buffer.length === 0)) return null;
    const out: Station[] = [];
    // Nur so weit mischen, wie von jeder laufenden Abfrage der nächste Sender bekannt ist.
    while (heads.some((h) => h.buffer.length > 0) && heads.every((h) => h.done || h.buffer.length > 0)) {
      let best = heads.find((h) => h.buffer.length > 0)!;
      for (const h of heads) if (h.buffer.length > 0 && byClicks(h.buffer[0], best.buffer[0]) < 0) best = h;
      out.push(best.buffer.shift()!);
    }
    return out;
  };
}

/** Überschaubare Auswahl (Lieblingssender, Beliebt) auf einmal holen und am Gerät sortieren. */
function collected(filter: StationFilter, order: NameOrder | 'popular', favoriteIds: () => Promise<string[]>): Source {
  let done = false;
  return async () => {
    if (done) return null;
    let list: Station[];
    if (filter.favoritesOnly) {
      list = (await byUuid((await favoriteIds()).map((id) => parseItemId(id).nativeId))).filter((s) => matchesFilter(s, filter));
    } else {
      const tags = filter.tags.length > 0 ? filter.tags : [''];
      const pages = await Promise.all(tags.map((t) => get<Station[]>(searchPath(filter, t, 'popular', POPULAR_COUNT, 0))));
      list = [...new Map(pages.flat().map((s) => [s.stationuuid, s])).values()];
    }
    if (filter.popular) list = list.sort(byClicks).slice(0, POPULAR_COUNT);
    done = true;
    return order === 'popular' ? list.sort(byClicks) : sortByName(list, order, (s) => s.name);
  };
}

/**
 * Sender seitenweise. Nach einem Fehler lädt next() dieselbe Seite erneut (kein Generator, der wäre dann beendet).
 * „Zuletzt gehört“ = gehörte Sender zuerst, danach alle übrigen 0–Z.
 */
export function stationPager(
  filter: StationFilter,
  order: StationOrder,
  ids: { recent: () => Promise<string[]>; favorites: () => Promise<string[]> },
) {
  const seen = new Set<string>();
  const rest = order === 'recent' ? 'name' : order;
  const tags = filter.tags.length > 0 ? filter.tags : [''];
  const next =
    filter.favoritesOnly || filter.popular
      ? collected(filter, rest, ids.favorites)
      : rest === 'popular'
        ? mergeSources(tags.map((t) => byPopularity(filter, t)))
        : byName(filter, rest);
  let recentDone = order !== 'recent';
  let ready: Station[] | null = null;

  return {
    async next(): Promise<IteratorResult<UnifiedItem[], void>> {
      if (!recentDone) {
        const uuids = (await ids.recent()).map((id) => parseItemId(id).nativeId);
        const found = new Map((await byUuid(uuids)).map((s) => [s.stationuuid, s]));
        let recent = uuids.map((id) => found.get(id)).filter((s): s is Station => !!s && matchesFilter(s, filter));
        if (filter.favoritesOnly || filter.popular) {
          // Nur gehörte Sender vorziehen, die auch zur eingeschränkten Auswahl gehören.
          ready = (await next()) ?? [];
          const allowed = new Set(ready.map((s) => s.stationuuid));
          recent = recent.filter((s) => allowed.has(s.stationuuid));
        }
        recentDone = true;
        return { done: false, value: cleanStations(recent, seen).map(toItem) };
      }
      const page = ready ?? (await next());
      ready = null;
      if (!page) return { done: true, value: undefined };
      return { done: false, value: cleanStations(page, seen).map(toItem) };
    },
  };
}

/** Gesamtzahl laut Verzeichnis; nur ohne Suchtext und nur für Land/alle Länder bekannt, sonst null. */
export async function stationTotal(filter: StationFilter): Promise<number | null> {
  const { name, tags, language, popular, highQuality, favoritesOnly, country } = filter;
  if (name.trim() || tags.length > 0 || language || popular || highQuality || favoritesOnly) return null;
  if (!country) {
    const s = await get<{ stations: number; stations_broken: number }>('stats');
    return s.stations - s.stations_broken;
  }
  const rows = await get<{ name: string; stationcount: number }[]>(`countrycodes/${country}?hidebroken=true`);
  return rows.find((r) => r.name === country)?.stationcount ?? null;
}

export const radioBrowserProvider: MusicProvider = {
  id: 'radiobrowser',
  name: 'Radio Browser',
  supportedTypes: ['station'],
  isAvailable: () => true,

  async search(query, options) {
    const page = await get<Station[]>(
      searchPath({ ...NO_FILTER, name: query }, '', 'popular', options?.limit ?? 20, 0),
      options?.signal,
    );
    return cleanStations(page, new Set()).map(toItem);
  },

  streamAttempts(item) {
    const uuid = parseItemId(item.id).nativeId;
    const { streamUrl } = item;
    return [
      {
        key: 'radiobrowser',
        resolve: async (signal) => {
          const [s] = await byUuid([uuid], signal);
          if (!s) throw new Error('Sender nicht mehr im Verzeichnis');
          // Klick melden (von der Doku erbeten, Grundlage der Beliebtheit) – Ergebnis egal.
          get(`url/${uuid}`).catch(() => undefined);
          return {
            url: s.url_resolved,
            mimeType: s.hls || /\.m3u8(\?|$)/i.test(s.url_resolved) ? 'application/x-mpegURL' : undefined,
            codec: s.codec || undefined,
            bitrateKbps: s.bitrate || undefined,
            source: 'radiobrowser',
            via: 'Radio Browser',
            isLocal: false,
            expiresAt: Date.now() + 10 * 60 * 1000,
          };
        },
      },
      // Verzeichnis nicht erreichbar oder Sender dort gelöscht: zuletzt bekannte Adresse.
      ...(streamUrl
        ? [
            {
              key: 'radiobrowser:gespeichert',
              resolve: async () => ({
                url: streamUrl,
                mimeType: /\.m3u8(\?|$)/i.test(streamUrl) ? 'application/x-mpegURL' : undefined,
                source: 'radiobrowser' as const,
                via: 'Radio Browser (gespeichert)',
                isLocal: false,
                expiresAt: Date.now() + 10 * 60 * 1000,
              }),
            },
          ]
        : []),
    ];
  },
};
