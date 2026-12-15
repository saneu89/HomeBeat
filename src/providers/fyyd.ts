import { htmlToText } from '@/services/chapters';
import { fetchJson } from '@/services/streams/fetchUtils';
import { makeItemId, parseItemId, type UnifiedItem } from '@/types/UnifiedItem';

import type { MusicProvider } from './MusicProvider';

/**
 * fyyd – deutschsprachiges Podcast-Verzeichnis, offene API ohne Schlüssel (https://github.com/eazyliving/fyyd-api).
 * Sendung = "fyyd:show:<id>", Folge = "fyyd:<id>"; Titel und Beschreibungen enthalten HTML-Zeichen.
 */
const API = 'https://api.fyyd.de/0.2';
const EPISODES_MAX = 50;
/** So viele Sendungen liefert „hot“ höchstens. */
const HOT_MAX = 50;
/** Groß genug für die ganze Kategorie „Stories for Kids“ (12.12.2026: 178 Sendungen). */
const CATEGORY_MAX = 300;
const ACTIVE_MS = 365 * 24 * 3_600_000;

interface FyPodcast {
  id: number;
  title: string | null;
  author?: string | null;
  language?: string | null;
  /** Letzte Folge. */
  lastpub?: string | null;
  description?: string | null;
  layoutImageURL?: string | null;
  imgURL?: string | null;
  xmlURL?: string | null;
  rank?: number;
}

interface FyEpisode {
  id: number;
  title: string;
  enclosure?: string | null;
  content_type?: string | null;
  duration?: number;
  imgURL?: string | null;
  pubdate?: string;
}

const api = async <T>(path: string, signal?: AbortSignal): Promise<T> =>
  (await fetchJson<{ data: T }>(`${API}/${path}`, { signal, timeoutMs: 12_000 })).data;

const showId = (item: UnifiedItem) => encodeURIComponent(parseItemId(item.id).nativeId.replace(/^show:/, ''));

const mapShow = (p: FyPodcast): UnifiedItem => ({
  id: makeItemId('fyyd', `show:${p.id}`),
  type: 'podcast',
  source: 'fyyd',
  title: htmlToText(p.title ?? ''),
  artist: htmlToText(p.author ?? ''),
  artworkUrl: p.layoutImageURL || p.imgURL || undefined,
  feedUrl: p.xmlURL || undefined,
  isLive: false,
  isExplicit: false,
});

export const fyydProvider: MusicProvider = {
  id: 'fyyd',
  name: 'fyyd',
  supportedTypes: ['podcast'],
  isAvailable: () => true,

  async search(query, options) {
    return ((await api<FyPodcast[] | null>(`search/podcast?term=${encodeURIComponent(query)}&count=${options?.limit ?? 15}`, options?.signal)) ?? []).filter((p) => p.title).map(mapShow);
  },

  async getDiscoverTracks(source, limit) {
    let shows: FyPodcast[];
    if (source.kind === 'category') {
      const all = (await api<{ podcasts?: FyPodcast[] }>(`category?category_id=${source.id}&count=${CATEGORY_MAX}&language=de`)).podcasts ?? [];
      // `language` filtert der Dienst nicht verlässlich; eingestellte Sendungen fallen weg.
      shows = all.filter((p) => p.language?.startsWith('de') && Date.parse(p.lastpub ?? '') > Date.now() - ACTIVE_MS);
    } else shows = await api<FyPodcast[]>(`feature/podcast/hot?language=de&count=${HOT_MAX}`);
    return shows
      .filter((p) => p.title)
      .sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0))
      .slice(0, limit)
      .map(mapShow);
  },

  async getDescription(show) {
    if (show.type !== 'podcast') return '';
    return (await api<FyPodcast>(`podcast?podcast_id=${showId(show)}`)).description ?? '';
  },

  async getAlbumTracks(show) {
    const data = await api<{ episodes?: FyEpisode[] }>(`podcast/episodes?podcast_id=${showId(show)}&count=${EPISODES_MAX}`);
    return (data.episodes ?? [])
      .filter((e) => e.enclosure)
      .map((e) => ({
        id: makeItemId('fyyd', String(e.id)),
        type: 'podcast_episode' as const,
        source: 'fyyd' as const,
        title: htmlToText(e.title),
        artist: show.title,
        year: e.pubdate ? new Date(e.pubdate).getFullYear() || undefined : undefined,
        durationSec: e.duration || undefined,
        artworkUrl: e.imgURL || show.artworkUrl,
        isLive: false,
        isExplicit: false,
      }));
  },

  streamAttempts(item) {
    if (item.type === 'podcast') return [];
    return [
      {
        key: 'fyyd',
        resolve: async (signal) => {
          const episode = await api<FyEpisode>(`episode?episode_id=${encodeURIComponent(parseItemId(item.id).nativeId)}`, signal);
          if (!episode.enclosure) throw new Error('fyyd: Folge ohne Audiodatei');
          return {
            url: episode.enclosure,
            mimeType: episode.content_type || 'audio/mpeg',
            source: 'fyyd' as const,
            via: 'fyyd',
            isLocal: false,
            expiresAt: Date.now() + 60 * 60 * 1000,
          };
        },
      },
    ];
  },
};
