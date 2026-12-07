import { getSecret } from '@/config/keys';
import { fetchJson } from '@/services/streams/fetchUtils';
import { makeItemId, parseItemId, type UnifiedItem } from '@/types/UnifiedItem';

import type { MusicProvider } from './MusicProvider';

/**
 * Podcast Index – https://podcastindex-org.github.io/docs-api/ (Auth: X-Auth-Key, X-Auth-Date,
 * Authorization = SHA-1(Key + Secret + Datum) als Hex). Ohne PODCAST_INDEX_KEY/-SECRET still übersprungen.
 * Suche liefert Podcasts (Sendungen); Antippen spielt die neuesten Folgen.
 * shortcut: ohne Schlüssel ungetestet (nur 403 ohne Auth geprüft); mit Schlüssel einmal „Quellen testen“.
 */
const API = 'https://api.podcastindex.org/api/1.0';
const EPISODES_MAX = 50;

interface PiFeed {
  id: number;
  title: string;
  author?: string;
  artwork?: string;
  image?: string;
}

interface PiEpisode {
  id: number;
  title: string;
  enclosureUrl: string;
  enclosureType?: string;
  duration?: number;
  image?: string;
  feedImage?: string;
  datePublished?: number;
}

async function sha1Hex(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function api<T>(path: string, signal?: AbortSignal): Promise<T> {
  const key = getSecret('PODCAST_INDEX_KEY');
  const secret = getSecret('PODCAST_INDEX_SECRET');
  if (!key || !secret) throw new Error('Podcast Index: kein Schlüssel');
  const date = String(Math.floor(Date.now() / 1000));
  return fetchJson<T>(`${API}${path}`, {
    headers: { 'User-Agent': 'HomeBeat', 'X-Auth-Key': key, 'X-Auth-Date': date, Authorization: await sha1Hex(key + secret + date) },
    signal,
  });
}

function mapEpisode(e: PiEpisode, show?: UnifiedItem): UnifiedItem {
  return {
    id: makeItemId('podcastindex', String(e.id)),
    type: 'podcast_episode',
    source: 'podcastindex',
    title: e.title,
    artist: show?.title ?? '',
    album: show?.title,
    year: e.datePublished ? new Date(e.datePublished * 1000).getFullYear() : undefined,
    durationSec: e.duration || undefined,
    artworkUrl: e.image || e.feedImage || show?.artworkUrl,
    isLive: false,
    isExplicit: false,
  };
}

export const podcastIndexProvider: MusicProvider = {
  id: 'podcastindex',
  name: 'Podcast Index',
  supportedTypes: ['podcast'],
  isAvailable: () => !!getSecret('PODCAST_INDEX_KEY') && !!getSecret('PODCAST_INDEX_SECRET'),

  async search(query, options) {
    const data = await api<{ feeds?: PiFeed[] }>(`/search/byterm?q=${encodeURIComponent(query)}&max=${options?.limit ?? 15}`, options?.signal);
    return (data.feeds ?? []).map((f) => ({
      id: makeItemId('podcastindex', `feed:${f.id}`),
      type: 'podcast' as const,
      source: 'podcastindex' as const,
      title: f.title,
      artist: f.author ?? '',
      artworkUrl: f.artwork || f.image || undefined,
      isLive: false,
      isExplicit: false,
    }));
  },

  async getAlbumTracks(show) {
    const feedId = parseItemId(show.id).nativeId.replace(/^feed:/, '');
    const data = await api<{ items?: PiEpisode[] }>(`/episodes/byfeedid?id=${encodeURIComponent(feedId)}&max=${EPISODES_MAX}`);
    return (data.items ?? []).map((e) => mapEpisode(e, show));
  },

  streamAttempts(item) {
    const { nativeId } = parseItemId(item.id);
    if (nativeId.startsWith('feed:')) return [];
    return [
      {
        key: 'podcastindex',
        resolve: async (signal) => {
          const data = await api<{ episode?: PiEpisode }>(`/episodes/byid?id=${encodeURIComponent(nativeId)}`, signal);
          if (!data.episode?.enclosureUrl) throw new Error('Podcast Index: Folge ohne Audiodatei');
          return {
            url: data.episode.enclosureUrl,
            mimeType: data.episode.enclosureType || 'audio/mpeg',
            source: 'podcastindex' as const,
            via: 'Podcast Index',
            isLocal: false,
            expiresAt: Date.now() + 60 * 60 * 1000,
          };
        },
      },
    ];
  },
};
