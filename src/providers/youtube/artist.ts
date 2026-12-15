import { YTNodes, type Innertube } from 'youtubei.js';

import { playlistTracks } from './discover';
import { getInnertube } from './innertube';
import { bestArtwork, mapItem, type ListItem } from './mapping';
import { normalizeText } from '@/services/matching';
import { makeItemId, type UnifiedItem } from '@/types/UnifiedItem';

import type { ArtistDetails, ArtistReleases, ReleaseKind } from '../MusicProvider';

type YtArtist = Awaited<ReturnType<Innertube['music']['getArtist']>>;
type Shelf = YtArtist['sections'][number];
type TwoRow = YTNodes.MusicTwoRowItem;

/** Alben parallel laden (Weiterladen der Songliste, „Alle abspielen“ bei Alben/Singles). */
const ALBUM_BATCH = 6;
/** shortcut: längere Playlists enden hier (5 Abrufe), bei Bedarf seitenweise nachladen wie bei „Alle Songs“. */
const PLAYLIST_LIMIT = 500;
const ARTIST_TTL_MS = 10 * 60_000;
const artistCache = new Map<string, { at: number; page: Promise<YtArtist> }>();

/** Künstlerseite einmal laden und für die Unterseiten („Alle Songs“, „Alle Alben“ …) kurz merken. */
function loadArtist(channelId: string): Promise<YtArtist> {
  const hit = artistCache.get(channelId);
  if (hit && Date.now() - hit.at < ARTIST_TTL_MS) return hit.page;
  const page = getInnertube().then((yt) => yt.music.getArtist(channelId));
  artistCache.set(channelId, { at: Date.now(), page });
  page.catch(() => artistCache.delete(channelId));
  return page;
}

function mapRelease(item: TwoRow, artist: string): UnifiedItem | null {
  if (item.item_type !== 'album' || !item.id) return null;
  const year = Number(item.year);
  return {
    id: makeItemId('yt', `album:${item.id}`),
    type: 'album',
    title: item.title.text ?? '',
    artist: item.artists?.map((a) => a.name).join(', ') || artist,
    artworkUrl: bestArtwork(item.thumbnail),
    year: Number.isFinite(year) && year > 0 ? year : undefined,
    source: 'yt',
    isLive: false,
    isExplicit: false,
  };
}

/** Eintrag aus „Das könnte Fans auch gefallen“. */
function mapArtist(item: TwoRow): UnifiedItem | null {
  if (item.item_type !== 'artist' || !item.id) return null;
  return {
    id: makeItemId('yt', `artist:${item.id}`),
    type: 'artist',
    title: item.title.text ?? '',
    artist: '',
    artworkUrl: bestArtwork(item.thumbnail),
    source: 'yt',
    isLive: false,
    isExplicit: false,
  };
}

/** Diskografie-Regal erkennen – sprachunabhängig über den Browse-Endpunkt. */
function releaseKind(shelf: Shelf): ReleaseKind | null {
  if (!shelf.is(YTNodes.MusicCarouselShelf)) return null;
  const first = shelf.contents[0] as TwoRow | undefined;
  if (first?.type !== 'MusicTwoRowItem' || first.item_type !== 'album') return null;
  const payload = shelf.header?.more_content?.endpoint?.payload as { browseId?: string; params?: string } | undefined;
  if (payload?.browseId?.startsWith('MPAD')) {
    // shortcut: params kodieren die Art (…egYIARo… = Alben, …egYIAhoC… = Singles & EPs), Stand 12/2026 – bei Änderung durch YouTube anpassen.
    return payload.params?.includes('egYIAhoC') ? 'singles' : 'albums';
  }
  // Kleine Künstler: Regal ohne „Mehr“-Knopf. Singles tragen „Single“/„EP“ im Untertitel.
  return /^(Single|EP)\b/.test(first.subtitle.text ?? '') ? 'singles' : 'albums';
}

export async function getYtArtist(
  channelId: string): Promise<ArtistDetails> {
  const page = await loadArtist(channelId);
  const header = page.header;
  const name = header?.title?.text ?? '';
  const thumbs =
    header?.type === 'MusicImmersiveHeader'
      ? (header as YTNodes.MusicImmersiveHeader).thumbnail?.contents
      : header?.type === 'MusicVisualHeader'
        ? (header as YTNodes.MusicVisualHeader).thumbnail
        : undefined;

  const songsShelf = page.sections.find((s): s is YTNodes.MusicShelf => s.type === 'MusicShelf');
  const topSongs = (songsShelf?.contents ?? [])
    .map((n) => (n.type === 'MusicResponsiveListItem' ? mapItem(n as ListItem) : null))
    .filter((i): i is UnifiedItem => !!i && i.type === 'track');

  const preview: Record<ReleaseKind, UnifiedItem[]> = { albums: [], singles: [] };
  for (const shelf of page.sections) {
    const kind = releaseKind(shelf);
    if (!kind) continue;
    for (const node of shelf.contents) {
      const r = node.type === 'MusicTwoRowItem' ? mapRelease(node as TwoRow, name) : null;
      if (r) preview[kind].push(r);
    }
  }

  const similar = page.sections
    .flatMap((shelf): UnifiedItem[] => (shelf.is(YTNodes.MusicCarouselShelf) ? shelf.contents.flatMap((n) => (n.is(YTNodes.MusicTwoRowItem) ? (mapArtist(n) ?? []) : [])) : []))
    .filter((a) => !a.id.endsWith(`:${channelId}`));

  return {
    item: {
      id: makeItemId('yt', `artist:${channelId}`),
      type: 'artist',
      title: name,
      artist: '',
      artworkUrl: bestArtwork(thumbs),
      source: 'yt',
      isLive: false,
      isExplicit: false,
    },
    topSongs,
    albums: preview.albums,
    singles: preview.singles,
    similar,
  };
}

/**
 * Komplette Diskografie einer Art (alle Seiten des Rasters).
 * YouTube liefert die Folgeseiten (ab 100 Einträgen) derzeit oft leer (am Rechner geprüft 03.12.2026,
 * auch mit neuer Sitzung) – dann `complete: false`, statt Vollständigkeit vorzutäuschen.
 */
export async function getYtArtistReleases(channelId: string, kind: ReleaseKind): Promise<ArtistReleases> {
  const page = await loadArtist(channelId);
  const name = page.header?.title?.text ?? '';
  const shelf = page.sections.find((s) => releaseKind(s) === kind);
  if (!shelf?.is(YTNodes.MusicCarouselShelf)) return { items: [], complete: true };

  const nodes: TwoRow[] = [];
  let complete = true;
  const more = shelf.header?.more_content?.endpoint;
  if (!more) {
    nodes.push(...shelf.contents.filter((n): n is TwoRow => n.is(YTNodes.MusicTwoRowItem)));
  } else {
    const yt = await getInnertube();
    const grid = await more.call(yt.actions, { client: 'YTMUSIC', parse: true });
    nodes.push(...(grid.contents_memo?.getType(YTNodes.MusicTwoRowItem) ?? []));
    let continuation = grid.contents_memo?.getType(YTNodes.Grid)?.[0]?.continuation ?? null;
    while (continuation) {
      const next = await yt.actions.execute('/browse', { client: 'YTMUSIC', continuation, parse: true });
      const items = next.continuation_contents_memo?.getType(YTNodes.MusicTwoRowItem) ?? [];
      if (items.length === 0) {
        complete = false;
        break;
      }
      nodes.push(...items);
      const cont = next.continuation_contents as { type?: string; continuation?: string } | undefined;
      continuation = cont?.type === 'gridContinuation' ? (cont.continuation ?? null) : null;
    }
  }
  const seen = new Set<string>();
  const items = nodes
    .map((n) => mapRelease(n, name))
    .filter((r): r is UnifiedItem => !!r && !seen.has(r.id) && !!seen.add(r.id));
  return { items, complete };
}

/** Titel eines Albums bzw. einer Single; fehlende Angaben (Künstler, Cover, Jahr) kommen vom Album. */
export async function getYtAlbumTracks(
  album: UnifiedItem): Promise<UnifiedItem[]> {
  if (album.type === 'playlist') {
    const list = await playlistTracks(album.id.replace(/^yt:playlist:/, ''), PLAYLIST_LIMIT);
    return list.map((t) => ({ ...t, artist: t.artist || album.artist, artworkUrl: t.artworkUrl ?? album.artworkUrl }));
  }
  const yt = await getInnertube();
  const nodes = (await yt.music.getAlbum(album.id.replace(/^yt:album:/, ''))).contents;
  const tracks: UnifiedItem[] = [];
  for (const node of nodes) {
    const t = mapItem(node);
    if (!t || t.type !== 'track') continue;
    tracks.push({
      ...t,
      artist: t.artist || album.artist,
      album: album.title,
      artworkUrl: t.artworkUrl ?? album.artworkUrl,
      year: album.year,
      isOfficial: true,
    });
  }
  return tracks;
}

/**
 * Alle Songs des Künstlers, seitenweise: erst die Songliste von YouTube Music (mit Weiterladen),
 * danach Titel aus Alben und Singles, die dort fehlen. Doppelte (gleiche ID oder gleicher
 * bereinigter Titel) werden zusammengefasst – die zuerst gefundene Fassung bleibt.
 */
export async function* ytArtistSongs(
  channelId: string): AsyncGenerator<UnifiedItem[], void, void> {
  const seen = new Set<string>();
  const fresh = (items: UnifiedItem[]) =>
    items.filter((t) => {
      const key = normalizeText(t.title);
      if (seen.has(t.id) || (key && seen.has(key))) return false;
      seen.add(t.id);
      if (key) seen.add(key);
      return true;
    });

  const page = await loadArtist(channelId);
  const songsShelf = page.sections.find((s): s is YTNodes.MusicShelf => s.type === 'MusicShelf');
  const browseId = (songsShelf?.endpoint?.payload as { browseId?: string } | undefined)?.browseId;
  if (browseId) {
    const yt = await getInnertube();
    let list = await yt.music.getPlaylist(browseId);
    for (;;) {
      const mapped = list.items
        .map((n) => (n.type === 'MusicResponsiveListItem' ? mapItem(n as ListItem) : null))
        .filter((i): i is UnifiedItem => !!i && i.type === 'track');
      yield fresh(mapped);
      if (!list.has_continuation) break;
      list = await list.getContinuation();
    }
  } else {
    // Ohne Songliste: wenigstens die Top-Songs der Künstlerseite.
    const top = (songsShelf?.contents ?? [])
      .map((n) => (n.type === 'MusicResponsiveListItem' ? mapItem(n as ListItem) : null))
      .filter((i): i is UnifiedItem => !!i && i.type === 'track');
    yield fresh(top);
  }

  const releases = [
    ...(await getYtArtistReleases(channelId, 'albums')).items,
    ...(await getYtArtistReleases(channelId, 'singles')).items,
  ];
  for (let i = 0; i < releases.length; i += ALBUM_BATCH) {
    const batch = releases.slice(i, i + ALBUM_BATCH);
    // Einzelne kaputte Alben überspringen statt die ganze Liste abzubrechen.
    const results = await Promise.allSettled(batch.map((r) => getYtAlbumTracks(r)));
    yield fresh(results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])));
  }
}
