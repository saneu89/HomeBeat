import { RADIO_COUNTRIES, type StationOrder } from '@/config/radio';
import { foldText, normalizeQuery } from '@/services/matching';
import { fetchJson } from '@/services/streams/fetchUtils';
import { makeItemId, parseItemId, type UnifiedItem } from '@/types/UnifiedItem';

import type { MusicProvider } from './MusicProvider';

/**
 * Radio Browser – offenes Senderverzeichnis ohne Schlüssel (https://api.radio-browser.info).
 * `all.api…` zeigt per DNS immer auf erreichbare Server; die Doku wünscht einen User-Agent – bewusst neutral, ohne App-Namen.
 */
const API = 'https://all.api.radio-browser.info/json';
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

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const load = () => fetchJson<T>(`${API}/${path}`, { headers: HEADERS, timeoutMs: 15_000, signal });
  // Der Dienst antwortet vereinzelt mit 502 – einmal wiederholen.
  return load().catch((e: unknown) => {
    signal?.throwIfAborted();
    if (e instanceof Error && /^HTTP 5/.test(e.message)) return load();
    throw e;
  });
}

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
    if (!other || s.votes > other.votes) best.set(key, s);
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

type ServerOrder = 'name' | 'nameDesc' | 'popular';

const searchPath = (f: StationFilter, tag: string, order: ServerOrder, limit: number, offset: number) =>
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

const startsWithLetter = (s: Station) => /^\p{L}/u.test(s.name);

/** Wie die Anzeige: Buchstaben zuerst, Ziffern und Sonderzeichen danach. */
const compareName = (a: Station, b: Station, direction: 1 | -1) => {
  const front = Number(!startsWithLetter(a)) - Number(!startsWithLetter(b));
  if (front !== 0) return front;
  const [x, y] = [foldText(a.name), foldText(b.name)];
  return x === y ? 0 : x < y ? -direction : direction;
};
const COMPARE: Record<ServerOrder, (a: Station, b: Station) => number> = {
  name: (a, b) => compareName(a, b, 1),
  nameDesc: (a, b) => compareName(a, b, -1),
  popular: (a, b) => b.clickcount - a.clickcount,
};

/** Gefundene Startstellen je Filter (bis zum App-Ende). */
const letterStarts = new Map<string, number>();

/**
 * Stelle kurz vor dem ersten Namen mit Buchstaben. Der Server sortiert Leerzeichen, Sonderzeichen und Ziffern vor A –
 * Hunderte bis Tausende Sender, teils absichtlich („- 0 N - …“, „0nline …“). Suche mit 1er-Abfragen: erst in
 * wachsenden Schritten, dann den Bereich achteln, bis er auf eine Seite passt.
 */
async function findLetterStart(filter: StationFilter, tag: string): Promise<number> {
  const key = searchPath(filter, tag, 'name', 0, 0);
  const known = letterStarts.get(key);
  if (known !== undefined) return known;
  let low = 0;
  let high = Infinity;
  let probes = [0, 50, 200, 800, 3200, 12800, 51200];
  for (;;) {
    const before = await Promise.all(
      probes.map(async (offset) => {
        const [s] = await get<Station[]>(searchPath(filter, tag, 'name', 1, offset));
        return !!s && !startsWithLetter(s);
      }),
    );
    const i = before.indexOf(false);
    if (i === 0 && probes[0] === 0) break;
    if (i !== 0) low = probes[i < 0 ? probes.length - 1 : i - 1];
    if (i >= 0) high = probes[i];
    if (high - low <= PAGE || high === Infinity) break;
    const step = Math.ceil((high - low) / 8);
    probes = Array.from({ length: 7 }, (_, n) => low + step * (n + 1)).filter((o) => o < high);
  }
  letterStarts.set(key, low);
  return low;
}

/** Liefert je Aufruf eine Seite, null = Ende. Nach einem Fehler holt der nächste Aufruf dieselbe Seite erneut. */
type Source = () => Promise<Station[] | null>;

/**
 * Sender eines Schlagworts ('' = alle) seitenweise vom Server.
 * A–Z beginnt bei A; Namen mit Ziffern und Sonderzeichen am Anfang folgen nach Z (wie im Telefonbuch).
 */
function serverPages(filter: StationFilter, tag: string, order: ServerOrder): Source {
  let offset = order === 'name' ? -1 : 0; // -1 = Startstelle noch unbekannt
  /** Ende des vorderen Teils (Ziffern/Sonderzeichen), der nach Z drankommt. */
  let frontEnd = 0;
  let phase: 'first' | 'main' | 'front' | 'end' = order === 'name' ? 'first' : 'main';

  return async () => {
    if (phase === 'end') return null;
    if (offset < 0) offset = await findLetterStart(filter, tag);

    const limit = phase === 'front' ? Math.min(PAGE, frontEnd - offset) : PAGE;
    let page = await get<Station[]>(searchPath(filter, tag, order, limit, offset));
    const last = page.length < limit;
    if (phase === 'first') {
      const i = page.findIndex(startsWithLetter);
      const skip = i < 0 ? page.length : i;
      frontEnd = offset + skip;
      offset += page.length;
      page = page.slice(skip);
      phase = 'main';
    } else {
      offset += page.length;
    }
    if (phase === 'front' ? last || offset >= frontEnd : last) {
      phase = phase === 'main' && frontEnd > 0 ? 'front' : 'end';
      offset = 0;
    }
    return page;
  };
}

/** Mehrere Schlagwörter (ODER) kann der Server nicht: je Schlagwort eine sortierte Abfrage, hier zu einer Liste gemischt. */
function mergeSources(sources: Source[], compare: (a: Station, b: Station) => number): Source {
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
      for (const h of heads) if (h.buffer.length > 0 && compare(h.buffer[0], best.buffer[0]) < 0) best = h;
      out.push(best.buffer.shift()!);
    }
    return out;
  };
}

/** Überschaubare Auswahl (Lieblingssender, Beliebt) auf einmal holen und am Gerät sortieren. */
function collected(filter: StationFilter, order: ServerOrder, favoriteIds: () => Promise<string[]>): Source {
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
    if (filter.popular) list = list.sort(COMPARE.popular).slice(0, POPULAR_COUNT);
    done = true;
    return list.sort(COMPARE[order]);
  };
}

/**
 * Sender seitenweise. Nach einem Fehler lädt next() dieselbe Seite erneut (kein Generator, der wäre dann beendet).
 * „Zuletzt gehört“ = gehörte Sender zuerst, danach alle übrigen A–Z.
 */
export function stationPager(
  filter: StationFilter,
  order: StationOrder,
  ids: { recent: () => Promise<string[]>; favorites: () => Promise<string[]> },
) {
  const seen = new Set<string>();
  const serverOrder: ServerOrder = order === 'recent' ? 'name' : order;
  const tags = filter.tags.length > 0 ? filter.tags : [''];
  const next =
    filter.favoritesOnly || filter.popular
      ? collected(filter, serverOrder, ids.favorites)
      : mergeSources(tags.map((t) => serverPages(filter, t, serverOrder)), COMPARE[serverOrder]);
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
