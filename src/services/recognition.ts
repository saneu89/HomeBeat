import { addRecognized } from '@/database/recognizedRepo';
import { deezerTrackByIsrc } from '@/providers/deezer';
import type { RecognizedSong } from '@/providers/shazam';
import { makeItemId, type UnifiedItem } from '@/types/UnifiedItem';

import { foldText } from './matching';
import { privateSession } from './privacy';

/**
 * Erkannte Songs in HomeBeat (Plan v9.2): Der Treffer wird ein Song wie aus dem Spotify-Import (Quelle `import`,
 * gleiche ID für denselben Song). Der StreamResolver spielt ihn über den Künstler-Titel-Abgleich, der Import-Abgleich
 * ersetzt ihn in Favoriten und Playlists später durch die echte Aufnahme.
 */
export function recognizedItem(song: RecognizedSong, durationSec?: number): UnifiedItem {
  return {
    id: makeItemId('import', foldText(`${song.artist}|${song.title}`)),
    type: 'track',
    title: song.title,
    artist: song.artist,
    album: song.album,
    durationSec,
    artworkUrl: song.artworkUrl,
    source: 'import',
    isLive: false,
    isExplicit: false,
    isrc: song.isrc,
  };
}

/** Mit ISRC zuerst die genaue Dauer holen: Dann trifft der Abgleich nur dieselbe Aufnahme (±5 s). */
export async function playableItem(song: RecognizedSong): Promise<UnifiedItem> {
  const known = song.isrc ? await deezerTrackByIsrc(song.isrc).catch(() => undefined) : undefined;
  return recognizedItem(song, known?.durationSec);
}

/** In „Erkannt“ merken – nicht in der privaten Sitzung. */
export async function rememberRecognized(song: RecognizedSong): Promise<void> {
  if (!privateSession.get()) await addRecognized(song);
}
