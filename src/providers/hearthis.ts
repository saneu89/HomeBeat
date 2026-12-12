import { fetchJson } from '@/services/streams/fetchUtils';
import { makeItemId, parseItemId, type UnifiedItem } from '@/types/UnifiedItem';

import type { MusicProvider } from './MusicProvider';

/**
 * hearthis.at – offene API ohne Schlüssel (https://hearthis.at/api-v2/), vor allem DJ-Sets.
 * ID = "<nutzer>/<permalink>"; der Stream liegt unter hearthis.app/<nutzer>/<permalink>/listen/
 * (leitet auf die MP3 weiter, geprüft 05.12.2026: HTTP 206 audio/mpeg).
 */
const API = 'https://api-v2.hearthis.at';
/** Ab dieser Länge gilt ein Eintrag als DJ-Set statt als Song. */
const MIX_MIN_SEC = 20 * 60;

interface HtTrack {
  title: string;
  permalink: string;
  duration?: string;
  description?: string;
  artwork_url?: string;
  artwork_url_retina?: string;
  user?: { username?: string; permalink?: string };
}

function mapTrack(t: HtTrack): UnifiedItem | null {
  if (!t.user?.permalink || !t.permalink) return null;
  const duration = Number(t.duration) || undefined;
  return {
    id: makeItemId('hearthis', `${t.user.permalink}/${t.permalink}`),
    type: duration && duration >= MIX_MIN_SEC ? 'mix' : 'track',
    source: 'hearthis',
    title: t.title,
    artist: t.user.username ?? '',
    durationSec: duration,
    artworkUrl: t.artwork_url_retina ?? t.artwork_url,
    isLive: false,
    isExplicit: false,
  };
}

export const hearthisProvider: MusicProvider = {
  id: 'hearthis',
  name: 'hearthis.at',
  supportedTypes: ['track', 'mix'],
  isAvailable: () => true,

  async search(query, options) {
    const url = `${API}/search/?t=${encodeURIComponent(query)}&page=1&count=${options?.limit ?? 20}`;
    const data = await fetchJson<HtTrack[] | unknown>(url, { signal: options?.signal });
    return (Array.isArray(data) ? (data as HtTrack[]) : []).map(mapTrack).filter((i): i is UnifiedItem => !!i);
  },

  /** Beliebte DJ-Sets der letzten Tage. */
  async getDiscoverTracks(_source, limit) {
    const data = await fetchJson<HtTrack[] | unknown>(`${API}/feed/?type=popular&page=1&count=${limit}`);
    return (Array.isArray(data) ? (data as HtTrack[]) : []).map(mapTrack).filter((i): i is UnifiedItem => i?.type === 'mix');
  },

  async getDescription(item) {
    const path = parseItemId(item.id).nativeId.split('/').map(encodeURIComponent).join('/');
    return (await fetchJson<HtTrack>(`${API}/${path}/`)).description ?? '';
  },

  streamAttempts(item) {
    const { nativeId } = parseItemId(item.id);
    return [
      {
        key: 'hearthis',
        resolve: async () => ({
          url: `https://hearthis.app/${nativeId.split('/').map(encodeURIComponent).join('/')}/listen/`,
          mimeType: 'audio/mpeg',
          source: 'hearthis' as const,
          via: 'hearthis.at',
          isLocal: false,
          expiresAt: Date.now() + 60 * 60 * 1000,
        }),
      },
    ];
  },
};
