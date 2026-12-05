import { fetchJson } from '@/services/streams/fetchUtils';
import { makeItemId, parseItemId, type UnifiedItem } from '@/types/UnifiedItem';

import type { MusicProvider } from './MusicProvider';

/**
 * Radio Browser – freie Senderdatenbank (https://api.radio-browser.info/), kein Schlüssel.
 * Laut Doku: Server aus der Liste zufällig wählen, eigenen User-Agent senden und beim Abspielen
 * /json/url/<uuid> aufrufen (zählt den Klick und liefert die aktuelle Stream-URL).
 */
const FALLBACK_SERVER = 'de1.api.radio-browser.info';
const HEADERS = { 'User-Agent': 'HomeBeat/0.8' };

interface RbStation {
  stationuuid: string;
  name: string;
  favicon?: string;
  tags?: string;
  country?: string;
  codec?: string;
  bitrate?: number;
  hls?: number;
}

let server: Promise<string> | null = null;

function getServer(): Promise<string> {
  server ??= fetchJson<{ name: string }[]>('https://all.api.radio-browser.info/json/servers', { headers: HEADERS })
    .then((list) => {
      const names = [...new Set(list.map((s) => s.name))];
      return names[Math.floor(Math.random() * names.length)] ?? FALLBACK_SERVER;
    })
    .catch(() => {
      server = null; // nächster Aufruf versucht die Liste erneut
      return FALLBACK_SERVER;
    });
  return server;
}

async function api<T>(path: string, signal?: AbortSignal): Promise<T> {
  return fetchJson<T>(`https://${await getServer()}/json${path}`, { headers: HEADERS, signal });
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function mapStation(s: RbStation): UnifiedItem {
  const tags = (s.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 2).map(capitalize);
  return {
    id: makeItemId('radiobrowser', s.stationuuid),
    type: 'station',
    source: 'radiobrowser',
    title: s.name.trim(),
    artist: tags.join(' & ') || s.country || 'Live-Radio',
    artworkUrl: s.favicon || undefined,
    isLive: true,
    isExplicit: false,
    bitrateKbps: s.bitrate || undefined,
    codec: s.codec || undefined,
  };
}

const LIST_PARAMS = 'hidebroken=true&order=clickcount&reverse=true';

/** Sender für den Radio-Tab; `tag` leer = beliebteste deutsche Sender. */
export async function radioStations(tag: string | undefined, signal?: AbortSignal): Promise<UnifiedItem[]> {
  const tagParam = tag ? `&tag=${encodeURIComponent(tag)}&tagExact=true` : '';
  const list = await api<RbStation[]>(`/stations/search?countrycode=DE${tagParam}&${LIST_PARAMS}&limit=40`, signal);
  return list.map(mapStation);
}

export const radioBrowserProvider: MusicProvider = {
  id: 'radiobrowser',
  name: 'Radio Browser',
  supportedTypes: ['station'],
  isAvailable: () => true,

  async search(query, options) {
    const list = await api<RbStation[]>(
      `/stations/search?name=${encodeURIComponent(query)}&${LIST_PARAMS}&limit=${options?.limit ?? 10}`,
      options?.signal,
    );
    return list.map(mapStation);
  },

  streamAttempts(item) {
    const { nativeId } = parseItemId(item.id);
    return [
      {
        key: 'radiobrowser',
        resolve: async (signal) => {
          const data = await api<{ ok?: boolean; url?: string; message?: string }>(`/url/${encodeURIComponent(nativeId)}`, signal);
          if (!data.url) throw new Error(`Radio Browser: ${data.message ?? 'keine Stream-URL'}`);
          return {
            url: data.url,
            mimeType: /\.m3u8(\?|$)/i.test(data.url) ? 'application/x-mpegURL' : undefined,
            codec: item.codec?.toLowerCase(),
            bitrateKbps: item.bitrateKbps,
            source: 'radiobrowser' as const,
            via: 'Radio Browser',
            isLocal: false,
            expiresAt: Date.now() + 60 * 60 * 1000,
          };
        },
      },
    ];
  },
};
