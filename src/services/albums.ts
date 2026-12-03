import { getProvider } from '@/providers';
import { parseItemId, type UnifiedItem } from '@/types/UnifiedItem';

import { AudioPlayerService } from './AudioPlayerService';
import { toast } from './toastStore';

/** So viele Alben gleichzeitig laden. */
const BATCH = 6;

/** Alle Titel mehrerer Alben in Reihenfolge. Einzelne fehlerhafte Alben werden übersprungen; scheitern alle, gibt es einen Fehler. */
export async function collectAlbumTracks(albums: UnifiedItem[]): Promise<UnifiedItem[]> {
  const out: UnifiedItem[] = [];
  let failed = 0;
  let lastError: unknown;
  for (let i = 0; i < albums.length; i += BATCH) {
    const results = await Promise.allSettled(
      albums.slice(i, i + BATCH).map(async (a) => {
        const provider = getProvider(parseItemId(a.id).source);
        if (!provider?.getAlbumTracks) throw new Error('Quelle liefert keine Albumtitel');
        return provider.getAlbumTracks(a);
      }),
    );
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

/** Album bzw. Single antippen: alle Titel abspielen. */
export async function playAlbum(album: UnifiedItem): Promise<void> {
  try {
    const tracks = await collectAlbumTracks([album]);
    if (tracks.length === 0) toast.show('Dieses Album enthält keine abspielbaren Songs.');
    else await AudioPlayerService.playItems(tracks);
  } catch (e) {
    toast.show(`Album konnte nicht geladen werden: ${e instanceof Error ? e.message : String(e)}`, 4000);
  }
}
