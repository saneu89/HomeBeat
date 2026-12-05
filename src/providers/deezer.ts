import { fetchJson } from '@/services/streams/fetchUtils';
import { makeItemId, type UnifiedItem } from '@/types/UnifiedItem';

/**
 * Deezer – offene Such-API ohne Schlüssel (https://developers.deezer.com/api/search), nur Metadaten.
 * Bisher nur für Suchvorschläge (v8.8); Deezer-Songs spielt der StreamResolver über den Abgleich
 * „Künstler – Titel“ mit Dauer bei den anderen Quellen. Keine Künstlerseiten (siehe SuggestionService).
 */
const API = 'https://api.deezer.com';

interface DzArtist { id: number; name: string; picture_medium?: string; picture_xl?: string }
interface DzAlbum { id: number; title: string; cover_medium?: string; cover_xl?: string; artist?: { name: string } }
interface DzTrack { id: number; title: string; duration?: number; explicit_lyrics?: boolean; isrc?: string; artist?: { name: string }; album?: DzAlbum }

const base = { source: 'deezer' as const, isLive: false, isExplicit: false };

export async function deezerSuggest(query: string, signal?: AbortSignal): Promise<UnifiedItem[]> {
  const q = encodeURIComponent(query);
  const [artists, tracks, albums] = await Promise.all([
    fetchJson<{ data?: DzArtist[] }>(`${API}/search/artist?q=${q}&limit=5`, { signal, timeoutMs: 4000 }),
    fetchJson<{ data?: DzTrack[] }>(`${API}/search?q=${q}&limit=6`, { signal, timeoutMs: 4000 }),
    fetchJson<{ data?: DzAlbum[] }>(`${API}/search/album?q=${q}&limit=3`, { signal, timeoutMs: 4000 }),
  ]);
  return [
    ...(artists.data ?? []).map((a) => ({ ...base, id: makeItemId('deezer', `artist:${a.id}`), type: 'artist' as const, title: a.name, artist: '', artworkUrl: a.picture_xl ?? a.picture_medium })),
    ...(tracks.data ?? []).map((t) => ({
      ...base,
      id: makeItemId('deezer', String(t.id)),
      type: 'track' as const,
      title: t.title,
      artist: t.artist?.name ?? '',
      album: t.album?.title,
      durationSec: t.duration || undefined,
      artworkUrl: t.album?.cover_xl ?? t.album?.cover_medium,
      isExplicit: !!t.explicit_lyrics,
      isrc: t.isrc,
    })),
    ...(albums.data ?? []).map((a) => ({ ...base, id: makeItemId('deezer', `album:${a.id}`), type: 'album' as const, title: a.title, artist: a.artist?.name ?? '', artworkUrl: a.cover_xl ?? a.cover_medium })),
  ];
}
