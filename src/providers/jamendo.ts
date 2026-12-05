import { getSecret } from '@/config/keys';
import { fetchJson } from '@/services/streams/fetchUtils';
import { makeItemId, parseItemId, type UnifiedItem } from '@/types/UnifiedItem';

import type { MusicProvider } from './MusicProvider';

/**
 * Jamendo – API v3.0 (https://developer.jamendo.com/v3.0/tracks), Suche nur mit JAMENDO_CLIENT_ID.
 * Der Stream selbst (prod-1.storage.jamendo.com, mp32 = MP3 VBR) braucht keinen Schlüssel
 * (geprüft 05.12.2026: HTTP 206). Ohne Schlüssel ist die Quelle trotzdem aus (isAvailable gilt für Suche
 * und Abspielen); Jamendo-Titel kommen dann über Openverse (Quelle „openverse“).
 */
const API = 'https://api.jamendo.com/v3.0';

interface JamTrack {
  id: string;
  name: string;
  artist_name?: string;
  album_name?: string;
  duration?: number;
  image?: string;
  audiodownload_allowed?: boolean;
}

function mapTrack(t: JamTrack): UnifiedItem {
  return {
    id: makeItemId('jamendo', t.id),
    type: 'track',
    source: 'jamendo',
    title: t.name,
    artist: t.artist_name ?? '',
    album: t.album_name || undefined,
    durationSec: t.duration || undefined,
    artworkUrl: t.image || undefined,
    isLive: false,
    isExplicit: false,
  };
}

export const jamendoProvider: MusicProvider = {
  id: 'jamendo',
  name: 'Jamendo',
  supportedTypes: ['track'],
  isAvailable: () => !!getSecret('JAMENDO_CLIENT_ID'),

  async search(query, options) {
    const url = `${API}/tracks/?client_id=${encodeURIComponent(getSecret('JAMENDO_CLIENT_ID') ?? '')}&format=json&search=${encodeURIComponent(query)}&limit=${options?.limit ?? 20}&imagesize=500`;
    const data = await fetchJson<{ headers?: { status?: string; error_message?: string }; results?: JamTrack[] }>(url, { signal: options?.signal });
    if (data.headers?.status === 'failed') throw new Error(`Jamendo: ${data.headers.error_message ?? 'Fehler'}`);
    return (data.results ?? []).map(mapTrack);
  },

  streamAttempts(item) {
    const { nativeId } = parseItemId(item.id);
    return [
      {
        key: 'jamendo',
        resolve: async () => ({
          url: `https://prod-1.storage.jamendo.com/?trackid=${encodeURIComponent(nativeId)}&format=mp32`,
          mimeType: 'audio/mpeg',
          codec: 'mp3',
          source: 'jamendo' as const,
          via: 'Jamendo',
          isLocal: false,
          expiresAt: Date.now() + 60 * 60 * 1000,
        }),
      },
    ];
  },
};
