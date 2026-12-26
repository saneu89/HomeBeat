import { YTNodes } from 'youtubei.js';

import { proxyAttempts } from './proxies';
import { youtubeDirectAttempts } from './streams';
import { getYtAlbumTracks, getYtArtist, getYtArtistReleases, ytArtistSongs } from './artist';
import { getYtDiscoverTracks } from './discover';
import { getInnertube } from './innertube';
import { poTokenDiagnostics } from './poToken';
import { mapArtistCard, mapItem, mapPanelVideo, type ListItem } from './mapping';
import { makeItemId, parseItemId, type ItemType, type UnifiedItem } from '@/types/UnifiedItem';

import type { MusicProvider, SearchOptions } from '../MusicProvider';

const FILTER_BY_TYPE: Partial<Record<ItemType, 'song' | 'album' | 'playlist' | 'artist'>> = {
  track: 'song',
  album: 'album',
  playlist: 'playlist',
  artist: 'artist',
};

/** "yt:artist:UC…" → "UC…" */
const channelOf = (artistId: string) => parseItemId(artistId).nativeId.replace(/^artist:/, '');

export const youtubeMusicProvider: MusicProvider = {
  id: 'yt',
  name: 'YouTube Music',
  supportedTypes: ['track', 'album', 'artist', 'playlist'],
  canResolveMatches: true,
  isAvailable: () => true,

  streamAttempts(item, quality) {
    const { nativeId } = parseItemId(item.id);
    if (item.type !== 'track' || nativeId.includes(':')) return [];
    return youtubeDirectAttempts(nativeId, quality);
  },

  fallbackStreamAttempts(item, quality) {
    const { nativeId } = parseItemId(item.id);
    if (item.type !== 'track' || nativeId.includes(':')) return [];
    return proxyAttempts(nativeId, quality);
  },

  diagnostics: poTokenDiagnostics,

  getArtist: (artistId) => getYtArtist(channelOf(artistId)),
  getArtistReleases: (artistId, kind) => getYtArtistReleases(channelOf(artistId), kind),
  artistSongs: (artistId) => ytArtistSongs(channelOf(artistId)),
  getAlbumTracks: (album) => getYtAlbumTracks(album),
  getDiscoverTracks: getYtDiscoverTracks,

  async getRadio(song) {
    const { nativeId } = parseItemId(song.id);
    const yt = await getInnertube();
    const panel = await yt.music.getUpNext(nativeId, true);
    return panel.contents.flatMap((n) => {
      // Gibt es einen Song als Aufnahme und als Video, steckt der Eintrag in einem Umschlag.
      const video = n.is(YTNodes.PlaylistPanelVideoWrapper) ? n.primary : n;
      return video?.is(YTNodes.PlaylistPanelVideo) && video.video_id && video.video_id !== nativeId ? [mapPanelVideo(video)] : [];
    });
  },

  async suggest(query, signal) {
    const yt = await getInnertube();
    signal?.throwIfAborted();
    const sections = await yt.music.getSearchSuggestions(query);
    signal?.throwIfAborted();
    const texts: string[] = [];
    const items: UnifiedItem[] = [];
    for (const section of sections) {
      for (const node of section.contents ?? []) {
        if (node.is(YTNodes.SearchSuggestion)) texts.push(node.suggestion.toString());
        else if (node.is(YTNodes.MusicResponsiveListItem)) {
          const mapped = mapItem(node as ListItem);
          if (mapped) items.push(mapped);
        }
      }
    }
    return { texts, items };
  },

  async search(query: string, options?: SearchOptions): Promise<UnifiedItem[]> {
    const yt = await getInnertube();
    options?.signal?.throwIfAborted();

    const singleType = options?.types?.length === 1 ? FILTER_BY_TYPE[options.types[0]] : undefined;
    const result = await yt.music.search(query, singleType ? { type: singleType } : undefined);
    options?.signal?.throwIfAborted();

    const items: UnifiedItem[] = [];
    const seen = new Set<string>();
    for (const shelf of result.contents ?? []) {
      const card = shelf.is(YTNodes.MusicCardShelf) ? mapArtistCard(shelf) : null;
      if (card && !seen.has(card.id)) {
        seen.add(card.id);
        items.push(card);
      }
      const entries = (shelf as { contents?: unknown[] }).contents ?? [];
      for (const node of entries) {
        if ((node as { type?: string }).type !== 'MusicResponsiveListItem') continue;
        const mapped = mapItem(node as ListItem);
        if (mapped && card && mapped.type === 'track' && !mapped.artist) mapped.artist = card.title;
        if (mapped && !seen.has(mapped.id)) {
          seen.add(mapped.id);
          items.push(mapped);
        }
      }
    }
    const wanted = options?.types;
    const filtered = wanted?.length ? items.filter((i) => wanted.includes(i.type)) : items;
    return options?.limit ? filtered.slice(0, options.limit) : filtered;
  },
};
