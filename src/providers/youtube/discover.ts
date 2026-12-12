import { YTNodes } from 'youtubei.js';

import type { DiscoverSource } from '@/config/discover';
import { foldText } from '@/services/matching';
import type { UnifiedItem } from '@/types/UnifiedItem';

import { getInnertube } from './innertube';
import { mapItem } from './mapping';

/**
 * youtubei.js hat nur getExplore() (ohne Genre-Inhalte) und getPlaylist(); Genres, Neuerscheinungen und die
 * gefilterte Playlist-Suche laufen deshalb direkt über die Browse-/Such-Endpunkte. Land = Sitzung (DE).
 */

/** Suchfilter „Empfohlene Playlists“ (von YouTube Music zusammengestellt) – ohne ihn kommen v. a. Nutzer-Playlists. */
const FEATURED_PLAYLISTS = 'EgeKAQQoADgBagwQDhAKEAMQBRAJEAQ%3D';

async function browse(browseId: string) {
  const yt = await getInnertube();
  return yt.actions.execute('/browse', { browseId, client: 'YTMUSIC', parse: true });
}

const tracksOf = (nodes: readonly { type: string }[]): UnifiedItem[] =>
  nodes
    .map((n) => (n.type === 'MusicResponsiveListItem' ? mapItem(n as YTNodes.MusicResponsiveListItem) : null))
    .filter((i): i is UnifiedItem => i?.type === 'track');

/** Playlist mit Folgeseiten, bis `limit` erreicht ist. */
export async function playlistTracks(id: string, limit: number): Promise<UnifiedItem[]> {
  const yt = await getInnertube();
  let page = await yt.music.getPlaylist(id);
  const tracks = tracksOf(page.items);
  while (tracks.length < limit && page.has_continuation) {
    page = await page.getContinuation();
    tracks.push(...tracksOf(page.items));
  }
  return tracks;
}

type GenreButtons = YTNodes.MusicNavigationButton[];
let genreButtons: Promise<GenreButtons> | null = null;

/** Übersichtsseite einmal je App-Start laden, alle Genre-Kacheln brauchen sie. */
function loadGenreButtons(): Promise<GenreButtons> {
  genreButtons ??= browse('FEmusic_moods_and_genres')
    .then((p) => [...(p.contents_memo?.getType(YTNodes.MusicNavigationButton) ?? [])])
    .catch((e: unknown) => {
      genreButtons = null;
      throw e;
    });
  return genreButtons;
}

async function genrePage(name: string) {
  const button = (await loadGenreButtons()).find((b) => foldText(b.button_text) === foldText(name));
  if (!button) return undefined;
  const yt = await getInnertube();
  return (await button.endpoint.call(yt.actions, { client: 'YTMUSIC', parse: true })).contents_memo;
}

async function genreTracks(name: string): Promise<UnifiedItem[]> {
  const page = await genrePage(name);
  // Nur das Regal „Musiktitel“ enthält Listeneinträge; Playlists, Videos und Alben sind Kacheln.
  return tracksOf((page?.getType(YTNodes.MusicCarouselShelf) ?? []).flatMap((s) => [...s.contents]));
}

/** Stimmungsseiten haben keine Songliste, nur Playlists: die mit genau diesem Titel, ohne `title` die erste. */
async function moodTracks(name: string, title: string | undefined, limit: number): Promise<UnifiedItem[]> {
  const lists = [...((await genrePage(name))?.getType(YTNodes.MusicTwoRowItem) ?? [])].filter((i) => i.item_type === 'playlist' && i.id);
  const hit = title ? lists.find((i) => foldText(i.title.toString()) === foldText(title)) : lists[0];
  return hit?.id ? playlistTracks(hit.id, limit) : [];
}

async function searchPlaylistTracks(query: string, limit: number): Promise<UnifiedItem[]> {
  const yt = await getInnertube();
  const page = await yt.actions.execute('/search', { query, params: FEATURED_PLAYLISTS, client: 'YTMUSIC', parse: true });
  const lists = [...(page.contents_memo?.getType(YTNodes.MusicResponsiveListItem) ?? [])].filter((i) => i.item_type === 'playlist' && i.id);
  const q = foldText(query);
  const title = (i: YTNodes.MusicResponsiveListItem) => foldText(i.title ?? '');
  const hit = lists.find((i) => title(i).startsWith(q)) ?? lists.find((i) => title(i).includes(q)) ?? lists[0];
  return hit?.id ? playlistTracks(hit.id, limit) : [];
}

async function newReleaseTracks(limit: number): Promise<UnifiedItem[]> {
  const page = await browse('FEmusic_new_releases');
  // RDCLAK… = redaktionelle Playlist; daneben steht ein persönlicher Mix (RDTMAK…), der ohne Konto nichts bringt.
  const list = page.contents_memo?.getType(YTNodes.MusicTwoRowItem)?.find((i) => i.id?.startsWith('VLRDCLAK'));
  return list?.id ? playlistTracks(list.id, limit) : [];
}

export async function getYtDiscoverTracks(source: DiscoverSource, limit: number): Promise<UnifiedItem[]> {
  if (source.provider !== 'yt') return [];
  switch (source.kind) {
    case 'playlist':
      return playlistTracks(source.id, limit);
    case 'newReleases':
      return newReleaseTracks(limit);
    case 'genre':
      return genreTracks(source.name);
    case 'mood':
      return moodTracks(source.name, source.playlist, limit);
    case 'playlistSearch':
      return searchPlaylistTracks(source.query, limit);
    case 'search':
      return []; // läuft über die normale Suche (DiscoverService)
  }
}
