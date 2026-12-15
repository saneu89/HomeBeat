import type { YTNodes } from 'youtubei.js';

import { makeItemId, type UnifiedItem } from '@/types/UnifiedItem';

export type ListItem = YTNodes.MusicResponsiveListItem;
export type Thumb = { url: string; width: number; height: number };

/** Höchste Auflösung wählen; YT-Music-Cover (googleusercontent) lassen sich per URL auf 1200 px hochsetzen. */
export function bestArtwork(thumbs: Thumb[] | undefined): string | undefined {
  if (!thumbs || thumbs.length === 0) return undefined;
  const best = [...thumbs].sort((a, b) => b.width * b.height - a.width * a.height)[0];
  if (/googleusercontent\.com|ggpht\.com/.test(best.url)) {
    return best.url.replace(/=w\d+-h\d+[^&?#]*/, '=w1200-h1200-l90-rj');
  }
  return best.url;
}

function isExplicit(item: Pick<ListItem, 'badges'> | Pick<YTNodes.PlaylistPanelVideo, 'badges'>): boolean {
  return (item.badges ?? []).some(
    (b) => (b as unknown as { icon_type?: string }).icon_type === 'MUSIC_EXPLICIT_BADGE',
  );
}

function joinNames(list: { name: string }[] | undefined): string {
  return (list ?? []).map((a) => a.name).filter(Boolean).join(', ');
}

export function mapItem(item: ListItem): UnifiedItem | null {
  const kind = item.item_type;
  const artwork = bestArtwork(item.thumbnails);
  const base = { source: 'yt' as const, isLive: false, isExplicit: isExplicit(item), artworkUrl: artwork };

  if ((kind === 'song' || kind === 'video') && item.id) {
    return {
      ...base,
      id: makeItemId('yt', item.id),
      type: 'track',
      isOfficial: kind === 'song',
      title: item.title ?? '',
      artist: joinNames(item.artists) || joinNames(item.authors) || item.author?.name || '',
      album: item.album?.name,
      durationSec: item.duration?.seconds || undefined,
    };
  }
  if (kind === 'album' && item.id) {
    return {
      ...base,
      id: makeItemId('yt', `album:${item.id}`),
      type: 'album',
      title: item.title ?? '',
      artist: joinNames(item.artists) || item.author?.name || '',
    };
  }
  if (kind === 'playlist' && item.id) {
    return {
      ...base,
      id: makeItemId('yt', `playlist:${item.id}`),
      type: 'playlist',
      title: item.title ?? '',
      artist: item.author?.name ?? '',
    };
  }
  if (kind === 'artist' && item.id) {
    return {
      ...base,
      id: makeItemId('yt', `artist:${item.id}`),
      type: 'artist',
      title: item.name ?? item.title ?? '',
      artist: '',
    };
  }
  return null;
}

/** Eintrag der Warteschlange, die YouTube Music zu einem Song vorschlägt (Radio). */
export function mapPanelVideo(video: YTNodes.PlaylistPanelVideo): UnifiedItem {
  return {
    id: makeItemId('yt', video.video_id),
    type: 'track',
    title: video.title.toString(),
    artist: joinNames(video.artists) || video.author,
    album: video.album?.name,
    durationSec: video.duration.seconds || undefined,
    artworkUrl: bestArtwork(video.thumbnail),
    source: 'yt',
    isLive: false,
    isExplicit: isExplicit(video),
  };
}

/**
 * „Top-Ergebnis“-Karte der Suche: Ist sie ein Künstler, wird er als eigener Treffer übernommen
 * (sonst fehlt er in der Trefferliste ganz). Songs in der Karte tragen keinen Künstlernamen.
 */
export function mapArtistCard(card: YTNodes.MusicCardShelf): UnifiedItem | null {
  const browseId = (card.on_tap?.payload as { browseId?: string } | undefined)?.browseId;
  if (!browseId?.startsWith('UC')) return null;
  return {
    id: makeItemId('yt', `artist:${browseId}`),
    type: 'artist',
    title: card.title.text ?? '',
    artist: '',
    artworkUrl: bestArtwork(card.thumbnail?.contents),
    source: 'yt',
    isLive: false,
    isExplicit: false,
    isOfficial: true,
  };
}
