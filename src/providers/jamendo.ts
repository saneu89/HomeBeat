import { getSecret } from '@/config/keys';
import { fetchJson } from '@/services/streams/fetchUtils';
import { makeItemId, parseItemId, type UnifiedItem } from '@/types/UnifiedItem';

import type { MusicProvider } from './MusicProvider';

/**
 * Jamendo – API v3.0 (https://developer.jamendo.com/v3.0/tracks), Suche nur mit JAMENDO_CLIENT_ID.
 * Der Stream selbst (prod-1.storage.jamendo.com, mp32 = MP3 VBR, flac = verlustfrei) braucht keinen Schlüssel
 * (geprüft 15.12.2026: HTTP 206). Ohne Schlüssel ist die Quelle trotzdem aus (isAvailable gilt für Suche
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

async function tracks(query: Record<string, string>, signal?: AbortSignal): Promise<UnifiedItem[]> {
  const params = new URLSearchParams({ client_id: getSecret('JAMENDO_CLIENT_ID') ?? '', format: 'json', imagesize: '500', ...query });
  const data = await fetchJson<{ headers?: { status?: string; error_message?: string }; results?: JamTrack[] }>(`${API}/tracks/?${params}`, { signal });
  if (data.headers?.status === 'failed') throw new Error(`Jamendo: ${data.headers.error_message ?? 'Fehler'}`);
  return (data.results ?? []).map(mapTrack);
}

export const jamendoProvider: MusicProvider = {
  id: 'jamendo',
  name: 'Jamendo',
  supportedTypes: ['track'],
  isAvailable: () => !!getSecret('JAMENDO_CLIENT_ID'),

  search: (query, options) => tracks({ search: query, limit: String(options?.limit ?? 20) }, options?.signal),
  losslessTracks: (artist, signal) => tracks({ artist_name: artist, limit: '200' }, signal),

  streamAttempts(item, quality) {
    const { nativeId } = parseItemId(item.id);
    const attempt = (key: string, format: string, mimeType: string, codec: string) => ({
      key,
      resolve: async () => ({
        url: `https://prod-1.storage.jamendo.com/?trackid=${encodeURIComponent(nativeId)}&format=${format}`,
        mimeType,
        codec,
        source: 'jamendo' as const,
        via: 'Jamendo',
        isLocal: false,
        expiresAt: Date.now() + 60 * 60 * 1000,
      }),
    });
    const mp3 = attempt('jamendo', 'mp32', 'audio/mpeg', 'mp3');
    return quality === 'best' ? [attempt('jamendo:flac', 'flac', 'audio/flac', 'flac'), mp3] : [mp3];
  },
};
