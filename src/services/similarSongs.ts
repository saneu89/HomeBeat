import { getProvider } from '@/providers';
import { deezerArtist, deezerRelated, deezerTopTracks } from '@/providers/deezer';
import { parseItemId, type UnifiedItem } from '@/types/UnifiedItem';
import { shuffled } from '@/utils/shuffle';

import { leadArtist } from './home';
import { bestMatch, normalizeText, primaryArtist } from './matching';
import { allowedItems } from './playbackSettings';

/** Gleicher Song trotz anderer ID (Deezer, YouTube, Datei). */
export const songKey = (item: UnifiedItem) => `${primaryArtist(item.artist)}|${normalizeText(item.title)}`;

/** Ohne Doppelte und ohne alles aus `known`. */
export function withoutKnown(songs: UnifiedItem[], known: Iterable<UnifiedItem>): UnifiedItem[] {
  const seen = new Set([...known].map(songKey));
  return songs.filter((s) => !seen.has(songKey(s)) && !!seen.add(songKey(s)));
}

/** Radio-Mix von YouTube Music zum Song; Songs anderer Quellen werden dort zuerst gesucht. */
async function youtubeRadio(song: UnifiedItem): Promise<UnifiedItem[]> {
  const yt = getProvider('yt');
  if (!yt?.getRadio) return [];
  const own = song.source === 'yt' && !parseItemId(song.id).nativeId.includes(':');
  const seed = own ? song : bestMatch(song, await yt.search(`${song.artist} ${song.title}`.trim(), { types: ['track'], limit: 10 }));
  return seed ? yt.getRadio(seed) : [];
}

/** Ersatz: bekannteste Songs ähnlicher Künstler laut Deezer. */
async function relatedTopSongs(song: UnifiedItem): Promise<UnifiedItem[]> {
  const artist = await deezerArtist(leadArtist(song.artist));
  if (!artist) return [];
  const related = (await deezerRelated(artist.id)).slice(0, 6);
  const lists = await Promise.allSettled([artist, ...related].map((a) => deezerTopTracks(a.id, 5)));
  return shuffled(lists.flatMap((l) => (l.status === 'fulfilled' ? l.value : [])));
}

/** Ähnliche Songs, ohne die aus `known`; wirft nur, wenn beide Wege scheitern. */
export async function similarSongs(song: UnifiedItem, known: Iterable<UnifiedItem>, limit = 25): Promise<UnifiedItem[]> {
  const pick = (songs: UnifiedItem[]) => withoutKnown(allowedItems(songs), [song, ...known]).slice(0, limit);
  const radio = pick(await youtubeRadio(song).catch(() => []));
  return radio.length > 0 ? radio : pick(await relatedTopSongs(song));
}
