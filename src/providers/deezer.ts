import { fetchJson } from '@/services/streams/fetchUtils';
import { makeItemId, type UnifiedItem } from '@/types/UnifiedItem';

import type { MusicProvider } from './MusicProvider';

/**
 * Deezer – öffentliche API ohne Schlüssel (https://developers.deezer.com/api), nur Metadaten.
 * Abgespielt wird der gleiche Song über die anderen Quellen (StreamResolver, „Künstler – Titel“).
 */
const API = 'https://api.deezer.com';

interface DeezerTrack {
  id: number;
  title: string;
  duration: number;
  isrc?: string;
  explicit_lyrics?: boolean;
  artist: { name: string };
  album?: { title?: string; cover_xl?: string };
}

async function tracks(path: string, signal?: AbortSignal): Promise<UnifiedItem[]> {
  // Fehler meldet Deezer mit HTTP 200 und einem error-Objekt.
  const res = await fetchJson<{ data?: DeezerTrack[]; error?: { message?: string } }>(`${API}/${path}`, { signal });
  if (res.error) throw new Error(`Deezer: ${res.error.message ?? 'unbekannter Fehler'}`);
  return (res.data ?? []).map((t) => ({
    id: makeItemId('deezer', String(t.id)),
    type: 'track',
    source: 'deezer',
    title: t.title,
    artist: t.artist.name,
    album: t.album?.title,
    durationSec: t.duration || undefined,
    artworkUrl: t.album?.cover_xl,
    isLive: false,
    isExplicit: !!t.explicit_lyrics,
    isrc: t.isrc || undefined,
  }));
}

export const deezerProvider: MusicProvider = {
  id: 'deezer',
  name: 'Deezer (nur Listen)',
  supportedTypes: ['track'],
  isAvailable: () => true,
  search: (query, options) => tracks(`search?q=${encodeURIComponent(query)}&limit=${options?.limit ?? 20}`, options?.signal),
  getDiscoverTracks: async (source, limit) =>
    source.provider === 'deezer' ? tracks(`playlist/${source.id}/tracks?limit=${limit}`) : [],
};
