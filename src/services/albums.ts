import { getProvider } from '@/providers';
import { deezerAlbumTracks } from '@/providers/deezer';
import type { UnifiedItem } from '@/types/UnifiedItem';

import { allowedItems } from './playbackSettings';

/** So viele Alben gleichzeitig laden. */
const BATCH = 6;

/** Titel eines Albums, einer Playlist, eines Hörbuchs oder Podcasts. */
export async function albumTracks(album: UnifiedItem): Promise<UnifiedItem[]> {
  // Deezer liefert nur Metadaten und steht deshalb nicht in PROVIDERS; gespielt wird über den Abgleich.
  if (album.source === 'deezer') return allowedItems(await deezerAlbumTracks(album));
  const provider = getProvider(album.source);
  if (!provider?.getAlbumTracks) throw new Error('Quelle liefert keine Titelliste');
  return allowedItems(await provider.getAlbumTracks(album));
}

/** Alle Titel mehrerer Alben in Reihenfolge. Einzelne fehlerhafte Alben werden übersprungen; scheitern alle, gibt es einen Fehler. */
export async function collectAlbumTracks(albums: UnifiedItem[]): Promise<UnifiedItem[]> {
  const out: UnifiedItem[] = [];
  let failed = 0;
  let lastError: unknown;
  for (let i = 0; i < albums.length; i += BATCH) {
    const results = await Promise.allSettled(albums.slice(i, i + BATCH).map(albumTracks));
    for (const r of results) {
      if (r.status === 'fulfilled') out.push(...r.value);
      else {
        failed++;
        lastError = r.reason;
      }
    }
  }
  if (out.length === 0 && failed > 0) throw lastError instanceof Error ? lastError : new Error(String(lastError));
  return out;
}
