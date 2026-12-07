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

export type StationOrder = 'name' | 'popular' | 'recent';

export interface StationFilter {
  /** Suchtext im Sendernamen. */
  name: string;
  /** Ländercode, leer = alle Länder. */
  country: string;
  /** Schlagwort, leer = alle Genres. */
  tag: string;
}

export interface Station {
  stationuuid: string;
  name: string;
  url_resolved: string;
  favicon: string;
  tags: string;
  country: string;
  countrycode: string;
  codec: string;
  bitrate: number;
  hls: number;
  votes: number;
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
    artist: tags.join(' & ') || s.country || 'Live-Radio',
    artworkUrl: /^https:/.test(s.favicon) && !/\.(ico|svg)(\?|$)/i.test(s.favicon) ? s.favicon : undefined,
    isLive: true,
    isExplicit: false,
    bitrateKbps: s.bitrate || undefined,
    codec: s.codec && !/unknown/i.test(s.codec) ? s.codec : undefined,
  };
}

const searchPath = (f: StationFilter, order: 'name' | 'clickcount', limit: number, offset: number) =>
  `stations/search?hidebroken=true&limit=${limit}&offset=${offset}&order=${order}&reverse=${order !== 'name'}` +
  (f.country ? `&countrycode=${f.country}` : '') +
  (f.tag ? `&tag=${encodeURIComponent(f.tag)}` : '') +
  (f.name.trim() ? `&name=${encodeURIComponent(normalizeQuery(f.name))}` : '');

const matchesFilter = (s: Station, f: StationFilter) =>
  (!f.country || s.countrycode === f.country) && (!f.tag || s.tags.includes(f.tag)) && foldText(s.name).includes(foldText(f.name));

const byUuid = (ids: string[], signal?: AbortSignal) => get<Station[]>(`stations/byuuid?uuids=${ids.join(',')}`, signal);

const startsWithLetter = (s: Station) => /^\p{L}/u.test(s.name);

/** Gefundene Startstellen je Filter (bis zum App-Ende). */
const letterStarts = new Map<string, number>();

/**
 * Stelle kurz vor dem ersten Namen mit Buchstaben. Der Server sortiert Leerzeichen, Sonderzeichen und Ziffern vor A –
 * Hunderte bis Tausende Sender, teils absichtlich („- 0 N - …“, „0nline …“). Suche mit 1er-Abfragen: erst in
 * wachsenden Schritten, dann den Bereich achteln, bis er auf eine Seite passt.
 */
async function findLetterStart(filter: StationFilter): Promise<number> {
  const key = JSON.stringify(filter);
  const known = letterStarts.get(key);
  if (known !== undefined) return known;
  let low = 0;
  let high = Infinity;
  let probes = [0, 50, 200, 800, 3200, 12800, 51200];
  for (;;) {
    const before = await Promise.all(
      probes.map(async (offset) => {
        const [s] = await get<Station[]>(searchPath(filter, 'name', 1, offset));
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

/**
 * Sender seitenweise. Nach einem Fehler lädt next() dieselbe Seite erneut (kein Generator, der wäre dann beendet).
 * A–Z beginnt bei A; Namen mit Ziffern und Sonderzeichen am Anfang folgen nach Z (wie im Telefonbuch).
 * „Zuletzt gehört“ = gehörte Sender zuerst, danach alle übrigen A–Z.
 */
export function stationPager(filter: StationFilter, order: StationOrder, recentIds: () => Promise<string[]>) {
  const seen = new Set<string>();
  let recentDone = order !== 'recent';
  let offset = order === 'popular' ? 0 : -1; // -1 = Startstelle noch unbekannt
  /** Ende des vorderen Teils (Ziffern/Sonderzeichen), der nach Z drankommt. */
  let frontEnd = 0;
  let phase: 'first' | 'main' | 'front' | 'end' = order === 'popular' ? 'main' : 'first';

  return {
    async next(): Promise<IteratorResult<UnifiedItem[], void>> {
      if (!recentDone) {
        const ids = (await recentIds()).map((id) => parseItemId(id).nativeId);
        const found = new Map((ids.length > 0 ? await byUuid(ids) : []).map((s) => [s.stationuuid, s]));
        recentDone = true;
        const recent = ids.map((id) => found.get(id)).filter((s): s is Station => !!s && matchesFilter(s, filter));
        return { done: false, value: cleanStations(recent, seen).map(toItem) };
      }
      if (phase === 'end') return { done: true, value: undefined };
      if (offset < 0) offset = await findLetterStart(filter);

      const limit = phase === 'front' ? Math.min(PAGE, frontEnd - offset) : PAGE;
      let page = await get<Station[]>(searchPath(filter, order === 'popular' ? 'clickcount' : 'name', limit, offset));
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
      return { done: false, value: cleanStations(page, seen).map(toItem) };
    },
  };
}

/** Gesamtzahl laut Verzeichnis; nur ohne Suchtext und Genre bekannt, sonst null. */
export async function stationTotal(filter: StationFilter): Promise<number | null> {
  if (filter.name.trim() || filter.tag) return null;
  if (!filter.country) {
    const s = await get<{ stations: number; stations_broken: number }>('stats');
    return s.stations - s.stations_broken;
  }
  const rows = await get<{ name: string; stationcount: number }[]>(`countrycodes/${filter.country}?hidebroken=true`);
  return rows.find((r) => r.name === filter.country)?.stationcount ?? null;
}

export const radioBrowserProvider: MusicProvider = {
  id: 'radiobrowser',
  name: 'Radio Browser',
  supportedTypes: ['station'],
  isAvailable: () => true,

  async search(query, options) {
    const page = await get<Station[]>(
      searchPath({ name: query, country: '', tag: '' }, 'clickcount', options?.limit ?? 20, 0),
      options?.signal,
    );
    return cleanStations(page, new Set()).map(toItem);
  },

  streamAttempts(item) {
    const uuid = parseItemId(item.id).nativeId;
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
    ];
  },
};
