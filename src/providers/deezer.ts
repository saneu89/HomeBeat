import { fetchJson } from '@/services/streams/fetchUtils';
import { makeItemId, type UnifiedItem } from '@/types/UnifiedItem';

/**
 * Deezer – offene Such-API ohne Schlüssel (https://developers.deezer.com/api/search), nur Metadaten.
 * Für Suchvorschläge (v8.8) und als Ausweichquelle der Charts (v8.9); Deezer-Songs spielt der StreamResolver über den Abgleich
 * „Künstler – Titel“ mit Dauer bei den anderen Quellen. Keine Künstlerseiten (siehe SuggestionService).
 */
const API = 'https://api.deezer.com';

interface DzArtist { id: number; name: string; picture_medium?: string; picture_xl?: string }
interface DzAlbum { id: number; title: string; cover_medium?: string; cover_xl?: string; artist?: { name: string } }
interface DzTrack { id: number; title: string; duration?: number; explicit_lyrics?: boolean; isrc?: string; artist?: { name: string }; album?: DzAlbum }

const base = { source: 'deezer' as const, isLive: false, isExplicit: false };

const mapTrack = (t: DzTrack): UnifiedItem => ({
  ...base,
  id: makeItemId('deezer', String(t.id)),
  type: 'track',
  title: t.title,
  artist: t.artist?.name ?? '',
  album: t.album?.title,
  durationSec: t.duration || undefined,
  artworkUrl: t.album?.cover_xl ?? t.album?.cover_medium,
  isExplicit: !!t.explicit_lyrics,
  isrc: t.isrc,
});

async function trackList(path: string): Promise<DzTrack[]> {
  // Fehler meldet Deezer mit HTTP 200 und einem error-Objekt.
  const res = await fetchJson<{ data?: DzTrack[]; error?: { message?: string } }>(`${API}/${path}`);
  if (res.error) throw new Error(`Deezer: ${res.error.message ?? 'unbekannter Fehler'}`);
  return res.data ?? [];
}

export const deezerPlaylistTracks = async (id: string, limit: number) => (await trackList(`playlist/${id}/tracks?limit=${limit}`)).map(mapTrack);

/** Titel eines Deezer-Albums; Albumname und Cover stehen nur beim Album. */
export async function deezerAlbumTracks(album: UnifiedItem): Promise<UnifiedItem[]> {
  const id = album.id.replace(/^deezer:album:/, '');
  return (await trackList(`album/${id}/tracks?limit=500`)).map((t) => ({ ...mapTrack(t), album: album.title, artworkUrl: album.artworkUrl }));
}

export async function deezerSuggest(query: string, signal?: AbortSignal): Promise<UnifiedItem[]> {
  const q = encodeURIComponent(query);
  const [artists, tracks, albums] = await Promise.all([
    fetchJson<{ data?: DzArtist[] }>(`${API}/search/artist?q=${q}&limit=5`, { signal, timeoutMs: 4000 }),
    fetchJson<{ data?: DzTrack[] }>(`${API}/search?q=${q}&limit=6`, { signal, timeoutMs: 4000 }),
    fetchJson<{ data?: DzAlbum[] }>(`${API}/search/album?q=${q}&limit=3`, { signal, timeoutMs: 4000 }),
  ]);
  return [
    ...(artists.data ?? []).map((a) => ({ ...base, id: makeItemId('deezer', `artist:${a.id}`), type: 'artist' as const, title: a.name, artist: '', artworkUrl: a.picture_xl ?? a.picture_medium })),
    ...(tracks.data ?? []).map(mapTrack),
    ...(albums.data ?? []).map((a) => ({ ...base, id: makeItemId('deezer', `album:${a.id}`), type: 'album' as const, title: a.title, artist: a.artist?.name ?? '', artworkUrl: a.cover_xl ?? a.cover_medium })),
  ];
}
