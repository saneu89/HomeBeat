import { fetchJson } from '@/services/streams/fetchUtils';
import { makeItemId, parseItemId, type UnifiedItem } from '@/types/UnifiedItem';

import type { MusicProvider } from './MusicProvider';

/**
 * Openverse – frei lizenzierte Audios (https://api.openverse.org/v1/), anonym 100/min bzw. 1000/Tag.
 * Nur Musik aus Quellen mit ganzen Titeln (Jamendo, ccMixter, Wikimedia); Freesound liefert
 * Geräusche bzw. nur Vorschauen und bleibt außen vor.
 */
const API = 'https://api.openverse.org/v1/audio/';
const SOURCES = 'jamendo,ccmixter,wikimedia_audio';

interface OvAudio {
  id: string;
  title?: string;
  creator?: string;
  url: string;
  duration?: number | null; // ms
  thumbnail?: string | null;
  filetype?: string | null;
}

function mapAudio(a: OvAudio): UnifiedItem {
  return {
    id: makeItemId('openverse', a.id),
    type: 'track',
    source: 'openverse',
    title: a.title ?? 'Ohne Titel',
    artist: a.creator ?? '',
    durationSec: a.duration ? Math.round(a.duration / 1000) : undefined,
    artworkUrl: a.thumbnail ?? undefined,
    isLive: false,
    isExplicit: false,
  };
}

export const openverseProvider: MusicProvider = {
  id: 'openverse',
  name: 'Openverse',
  supportedTypes: ['track'],
  isAvailable: () => true,

  async search(query, options) {
    const url = `${API}?q=${encodeURIComponent(query)}&source=${SOURCES}&category=music&page_size=${options?.limit ?? 20}`;
    const data = await fetchJson<{ results?: OvAudio[] }>(url, { signal: options?.signal });
    return (data.results ?? []).map(mapAudio);
  },

  streamAttempts(item) {
    const { nativeId } = parseItemId(item.id);
    return [
      {
        key: 'openverse',
        resolve: async (signal) => {
          const a = await fetchJson<OvAudio>(`${API}${encodeURIComponent(nativeId)}/`, { signal });
          return {
            url: a.url,
            mimeType: a.filetype === 'ogg' ? 'audio/ogg' : 'audio/mpeg',
            source: 'openverse' as const,
            via: 'Openverse',
            isLocal: false,
            expiresAt: Date.now() + 60 * 60 * 1000,
          };
        },
      },
    ];
  },
};
