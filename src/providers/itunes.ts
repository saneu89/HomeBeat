import { fetchJson, fetchWithTimeout } from '@/services/streams/fetchUtils';
import { makeItemId, parseItemId, type UnifiedItem } from '@/types/UnifiedItem';

import type { MusicProvider } from './MusicProvider';
import { parseFeed, type Feed } from './rss';

/**
 * Apple Podcasts – offene Suche ohne Schlüssel (iTunes Search API, etwa 20 Abfragen/min). Sie kennt nur Sendungen;
 * Folgen und Beschreibung stehen im RSS-Feed der Sendung.
 * Sendung = "itunes:<collectionId>", Folge = "itunes:<collectionId>/<guid>".
 */
const API = 'https://itunes.apple.com';
const EPISODES_MAX = 50;
const FEED_TTL_MS = 30 * 60_000;

interface ItShow {
  collectionId: number;
  collectionName?: string;
  artistName?: string;
  feedUrl?: string;
  artworkUrl600?: string;
  artworkUrl100?: string;
  trackExplicitness?: string;
}

/** Manche Feeds sind mehrere MB groß: zwischen Detailseite und Abspielen nicht neu laden. */
const feeds = new Map<string, { at: number; feed: Promise<Feed> }>();

async function loadFeed(id: string, feedUrl?: string): Promise<Feed> {
  const url = feedUrl ?? (await fetchJson<{ results?: ItShow[] }>(`${API}/lookup?id=${encodeURIComponent(id)}`)).results?.[0]?.feedUrl;
  if (!url) throw new Error('Apple Podcasts: Diese Sendung nennt keinen Feed.');
  const res = await fetchWithTimeout(url, { timeoutMs: 20_000 });
  if (!res.ok) throw new Error(`HTTP ${res.status} beim Laden des Podcast-Feeds`);
  return parseFeed(await res.text());
}

function feedOf(id: string, feedUrl?: string): Promise<Feed> {
  const hit = feeds.get(id);
  if (hit && Date.now() - hit.at < FEED_TTL_MS) return hit.feed;
  const feed = loadFeed(id, feedUrl);
  feeds.set(id, { at: Date.now(), feed });
  feed.catch(() => feeds.delete(id));
  return feed;
}

const showId = (item: UnifiedItem) => parseItemId(item.id).nativeId.split('/')[0];

export const itunesProvider: MusicProvider = {
  id: 'itunes',
  name: 'Apple Podcasts',
  supportedTypes: ['podcast'],
  isAvailable: () => true,

  async search(query, options) {
    const params = new URLSearchParams({ media: 'podcast', country: 'DE', limit: String(options?.limit ?? 15), term: query });
    const data = await fetchJson<{ results?: ItShow[] }>(`${API}/search?${params}`, { signal: options?.signal });
    return (data.results ?? [])
      .filter((s) => s.collectionName && s.feedUrl)
      .map((s) => ({
        id: makeItemId('itunes', String(s.collectionId)),
        type: 'podcast' as const,
        source: 'itunes' as const,
        title: s.collectionName!,
        artist: s.artistName ?? '',
        artworkUrl: s.artworkUrl600 ?? s.artworkUrl100,
        isLive: false,
        isExplicit: s.trackExplicitness === 'explicit',
        feedUrl: s.feedUrl,
      }));
  },

  getDescription: async (show) => (show.type === 'podcast' ? (await feedOf(showId(show), show.feedUrl)).description : ''),

  async getAlbumTracks(show) {
    const id = showId(show);
    return (await feedOf(id, show.feedUrl)).episodes.slice(0, EPISODES_MAX).map((e) => ({
      id: makeItemId('itunes', `${id}/${e.guid}`),
      type: 'podcast_episode' as const,
      source: 'itunes' as const,
      title: e.title,
      artist: show.title,
      year: e.year,
      durationSec: e.durationSec,
      artworkUrl: e.artworkUrl ?? show.artworkUrl,
      isLive: false,
      isExplicit: show.isExplicit,
    }));
  },

  streamAttempts(item) {
    if (item.type === 'podcast') return [];
    return [
      {
        key: 'itunes',
        resolve: async () => {
          const { nativeId } = parseItemId(item.id);
          const guid = nativeId.slice(nativeId.indexOf('/') + 1);
          const episode = (await feedOf(showId(item))).episodes.find((e) => e.guid === guid);
          if (!episode) throw new Error('Apple Podcasts: Die Folge steht nicht mehr im Feed.');
          return {
            url: episode.url,
            mimeType: episode.mimeType || 'audio/mpeg',
            source: 'itunes' as const,
            via: 'Apple Podcasts',
            isLocal: false,
            expiresAt: Date.now() + 60 * 60 * 1000,
          };
        },
      },
    ];
  },
};
