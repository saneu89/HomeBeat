import TrackPlayer, { Event, type BrowseCategory, type BrowseItem } from '@rntp/player';
import { AppState } from 'react-native';

import { listFollowedArtists } from '@/database/artistRepo';
import { readCache, writeCache } from '@/database/cacheRepo';
import { listDownloadItems } from '@/database/downloadRepo';
import { findLibraryTracks, getFavoriteStations, getFavoriteTracks, getRecentlyPlayed } from '@/database/libraryRepo';
import { getPlaylistEntries, listPlaylists } from '@/database/playlistRepo';
import { listRecognized } from '@/database/recognizedRepo';
import { getStartedItems, ownPlaylistItem } from '@/database/recentRepo';
import { listRecentSearches } from '@/database/searchRepo';
import { getProvider } from '@/providers';
import { stationPager } from '@/providers/radiobrowser';
import type { UnifiedItem } from '@/types/UnifiedItem';
import { sortByName } from '@/utils/sortName';

import Devices from '../../modules/devices/index';
import { AudioPlayerService, CAR_PLACEHOLDER, CAR_PREFIX } from './AudioPlayerService';
import { keepAwake } from './background';
import { DownloadService } from './DownloadService';
import { getLocalMusic } from './localMusic';
import { ARTIST_SEPARATORS, foldText, primaryArtist } from './matching';
import { allowedItems, playbackSettings } from './playbackSettings';
import { DEFAULT_FILTER } from './radioView';
import { recognizedItem } from './recognition';
import { RecommendationService } from './RecommendationService';
import { noteStart } from './startLog';

/**
 * Android Auto (Abschnitt „Android Auto“ im Master-Prompt): Menü für @rntp/player (`setBrowseTree`).
 * Der Player merkt sich das Menü selbst und zeigt es auch, wenn HomeBeat noch gar nicht läuft.
 * Angetippt wird dort ein Platzhalter mit der Kennung `car:<Liste>|<Song-ID>`; `select` startet daraufhin die ganze
 * Liste in der App – mit frisch geholter Adresse, Ausweichquellen und Warteschlange wie auf dem Handy.
 * UI-frei: läuft auch ohne geöffnete App.
 */

/** Das Menü wird als Ganzes übertragen und gespeichert, und im Auto blättert niemand lange. Gespielt wird immer die ganze Liste. */
const MAX_SONGS = 50;
const MAX_FOLDERS = 20;
const MAX_ARTISTS = 100;
const MAX_ARTIST_SONGS = 25;
const MAX_SEARCHES = 10;
const STATIONS_KEY = 'auto:sender';
const DAY_MS = 24 * 60 * 60 * 1000;
/** Neue Netzabrufe je Menü-Aufbau (letzte Suchen, Lieblingskünstler ohne eigene Songs); der Rest kommt beim nächsten Mal. */
const FETCHES_PER_BUILD = 8;
let fetchBudget = 0;

interface CarList {
  items: UnifiedItem[];
  /** Für „Kürzlich gehört“. */
  context?: UnifiedItem;
}

/** Beliebte Sender, einmal am Tag neu; ohne Netz der letzte Stand. */
async function popularStations(): Promise<UnifiedItem[]> {
  const cached = await readCache<UnifiedItem[]>(STATIONS_KEY).catch(() => null);
  if (cached && Date.now() - cached.fetchedAt < DAY_MS) return cached.value;
  try {
    const none = async () => [];
    const { value } = await stationPager({ ...DEFAULT_FILTER, name: '' }, 'popular', { recent: none, favorites: none }).next();
    if (!value?.length) return cached?.value ?? [];
    await writeCache(STATIONS_KEY, value);
    return value;
  } catch {
    return cached?.value ?? [];
  }
}

/** Songs aus dem Netz, einen Tag aufgehoben; ohne Netz oder ohne Abruf-Budget der letzte Stand. */
async function cachedSongs(cacheKey: string, fetcher: () => Promise<UnifiedItem[] | undefined>): Promise<UnifiedItem[]> {
  const cached = await readCache<UnifiedItem[]>(cacheKey).catch(() => null);
  if (cached && Date.now() - cached.fetchedAt < DAY_MS) return cached.value;
  if (playbackSettings.get().offlineMode || fetchBudget <= 0) return cached?.value ?? [];
  fetchBudget--;
  try {
    const songs = allowedItems((await fetcher()) ?? []).filter((i) => i.type === 'track');
    if (songs.length > 0) await writeCache(cacheKey, songs);
    return songs.length > 0 ? songs : (cached?.value ?? []);
  } catch {
    return cached?.value ?? [];
  }
}

const isPlayable = (i: UnifiedItem) => i.type === 'track' || i.type === 'station' || i.type === 'podcast_episode' || i.type === 'mix';
const yt = () => getProvider('yt');

/** Eine letzte Suche als Songliste: der angetippte Song selbst, die Songs des Künstlers oder YouTube-Treffer zum Text. */
async function searchSongs(key: string): Promise<UnifiedItem[]> {
  const search = (await listRecentSearches()).find((s) => s.key === key);
  if (!search) return [];
  const { item, query } = search;
  if (item && isPlayable(item)) return [item];
  if (item?.type === 'artist' && item.source === 'yt') return cachedSongs(`auto:kuenstler:${item.id}`, async () => (await yt()?.getArtist?.(item.id))?.topSongs);
  return cachedSongs(`auto:suche:${key}`, async () => yt()?.search(query, { types: ['track'], limit: MAX_SONGS }));
}

/** Künstler aus Lieblingskünstlern und eigener Bibliothek (Favoriten, Playlists, Verlauf), je mit seinen Songs. */
async function artistLists(): Promise<Map<string, { name: string; songs: UnifiedItem[]; followed?: UnifiedItem }>> {
  const artists = new Map<string, { name: string; songs: UnifiedItem[]; followed?: UnifiedItem }>();
  const keyOf = (name: string) => foldText(primaryArtist(name) || name);
  for (const song of await findLibraryTracks('', 5000)) {
    const name = song.artist.split(ARTIST_SEPARATORS)[0]?.trim();
    if (!name) continue;
    const entry = artists.get(keyOf(name)) ?? { name, songs: [] };
    if (entry.songs.length < MAX_ARTIST_SONGS) entry.songs.push(song);
    artists.set(keyOf(name), entry);
  }
  for (const { item } of await listFollowedArtists()) {
    const entry = artists.get(keyOf(item.title)) ?? { name: item.title, songs: [] };
    artists.set(keyOf(item.title), { ...entry, followed: item });
  }
  return artists;
}

/** Während eines Menü-Aufbaus einmal gelesen, nicht je Künstler-Ordner. */
let artistsOfBuild: ReturnType<typeof artistLists> | null = null;

async function artistSongs(key: string): Promise<UnifiedItem[]> {
  const entry = (await (artistsOfBuild ?? artistLists())).get(key);
  if (!entry) return [];
  if (entry.songs.length > 0 || entry.followed?.source !== 'yt') return entry.songs;
  const { id } = entry.followed;
  return (await cachedSongs(`auto:kuenstler:${id}`, async () => (await yt()?.getArtist?.(id))?.topSongs)).slice(0, MAX_ARTIST_SONGS);
}

/**
 * Alle Einträge einer Liste. Schlüssel: songs, mix:<Name>, kuerzlich, weiterhoeren, favoriten, playlist:<ID>, downloads,
 * handy, lieblingssender, sender, suche:<Schlüssel der letzten Suche>, erkannt, kuenstler:<Name gefaltet>.
 */
async function loadList(key: string): Promise<CarList> {
  const [kind, raw = ''] = key.split(/:(.*)/s);
  const arg = decodeURIComponent(raw);
  switch (kind) {
    case 'songs':
      return { items: allowedItems((await RecommendationService.get())?.songs ?? []) };
    case 'mix':
      return { items: allowedItems((await RecommendationService.get())?.mixes.find((m) => m.name === arg)?.songs ?? []) };
    case 'favoriten':
      return { items: (await getFavoriteTracks()).filter((i) => i.type === 'track') };
    case 'playlist': {
      const list = (await listPlaylists()).find((p) => p.id === Number(arg));
      return list ? { items: (await getPlaylistEntries(list.id)).map((e) => e.item), context: ownPlaylistItem(list.id, list.name) } : { items: [] };
    }
    case 'downloads':
      await DownloadService.init();
      return { items: (await listDownloadItems()).filter((i) => DownloadService.infoFor(i.id)?.status === 'done') };
    case 'handy':
      return { items: await getLocalMusic() };
    case 'lieblingssender':
      return { items: await getFavoriteStations() };
    case 'sender':
      return { items: await popularStations() };
    case 'kuerzlich':
      return { items: (await getRecentlyPlayed(MAX_SONGS)).filter((i) => i.type === 'track') };
    case 'weiterhoeren':
      return { items: (await getStartedItems(MAX_SONGS)).map((s) => s.item) };
    case 'suche':
      return { items: await searchSongs(arg) };
    case 'erkannt':
      return { items: (await listRecognized(MAX_SONGS)).map((e) => recognizedItem(e)) };
    case 'kuenstler':
      return { items: await artistSongs(arg) };
    default:
      return { items: [] };
  }
}

/** Hier spielt ein Eintrag allein, nicht die ganze Liste. */
const playsAlone = (key: string, item: UnifiedItem) => key === 'lieblingssender' || key === 'sender' || key === 'weiterhoeren' || item.type === 'station';
const listKey = (kind: string, arg: string) => `${kind}:${encodeURIComponent(arg)}`;

function entries(key: string, { items }: CarList): BrowseItem[] {
  return items
    .filter((i) => !i.unresolved)
    .slice(0, MAX_SONGS)
    .map((i) => ({
      mediaId: `${CAR_PREFIX}${key}|${i.id}`,
      url: CAR_PLACEHOLDER,
      title: i.title,
      artist: i.artist,
      artworkUrl: playbackSettings.get().offlineMode ? undefined : i.artworkUrl || undefined,
      duration: i.durationSec,
      isLive: i.isLive || undefined,
    }));
}

/** Eine Liste, die sich nicht laden lässt, fehlt im Menü – die übrigen bleiben. */
const songs = async (key: string) => entries(key, await loadList(key).catch(() => ({ items: [] })));
const folder = async (key: string, title: string, artist?: string, artworkUrl?: string): Promise<BrowseItem[]> => {
  const children = await songs(key);
  return children.length > 0 ? [{ mediaId: key, title, artist, artworkUrl: artworkUrl ?? children[0].artworkUrl, children }] : [];
};

/**
 * Android Auto zeigt die vier Bereiche als Reiter oben (mehr nimmt es nicht): Start, Bibliothek, Radio, Suchen.
 * Eine echte Suche (Lupe) bietet @rntp/player nicht; „Suchen“ zeigt deshalb, was auf dem Handy schon gesucht wurde.
 */
export async function buildCarMenu(): Promise<BrowseCategory[]> {
  fetchBudget = FETCHES_PER_BUILD;
  const artists = artistLists();
  artistsOfBuild = artists;
  try {
    return await buildCategories(artists);
  } finally {
    artistsOfBuild = null;
  }
}

async function buildCategories(artistsPromise: ReturnType<typeof artistLists>): Promise<BrowseCategory[]> {
  const [mixes, playlists, searches, artists] = await Promise.all([
    RecommendationService.get().then((r) => r?.mixes ?? [], () => []),
    listPlaylists().catch(() => []),
    listRecentSearches().catch(() => []),
    artistsPromise.catch(() => new Map<string, { name: string }>()),
  ]);
  const playlistFolders = (await Promise.all(playlists.slice(0, MAX_FOLDERS).map((p) => folder(`playlist:${p.id}`, p.coverKind === 'icon' ? `${p.icon} ${p.name}` : p.name, undefined, p.art.uri)))).flat();
  const searchEntries = (
    await Promise.all(
      searches.slice(0, MAX_SEARCHES).map(async (search) => {
        const key = listKey('suche', search.key);
        const found = await songs(key);
        // Ein angetippter Song steht direkt in der Liste, alles andere als Ordner mit den Treffern.
        if (search.item && isPlayable(search.item)) return found;
        return found.length > 0 ? [{ mediaId: key, title: search.query, artist: search.item ? 'Künstler' : 'Suche', artworkUrl: found[0].artworkUrl, children: found }] : [];
      }),
    )
  ).flat();
  const artistFolders = (
    await Promise.all(sortByName([...artists], 'name', ([, a]) => a.name).slice(0, MAX_ARTISTS).map(([key, a]) => folder(listKey('kuenstler', key), a.name)))
  ).flat();

  const categories: BrowseCategory[] = [
    {
      mediaId: 'start',
      title: 'Start',
      childrenStyle: { browsable: 'grid', playable: 'list' },
      items: [
        ...(await folder('kuerzlich', 'Kürzlich gehört')),
        ...(await folder('weiterhoeren', 'Weiterhören')),
        ...(await Promise.all(mixes.map((m) => folder(listKey('mix', m.name), `Mix: ${m.name}`)))).flat(),
        ...(await folder('songs', 'Songs für dich')),
      ],
    },
    {
      mediaId: 'bibliothek',
      title: 'Bibliothek',
      items: [
        ...(await folder('favoriten', 'Favoriten')),
        ...(playlistFolders.length > 0 ? [{ mediaId: 'playlists', title: 'Eigene Playlists', children: playlistFolders }] : []),
        ...(await folder('downloads', 'Offline-Downloads')),
        ...(await folder('handy', 'Auf diesem Handy')),
      ],
    },
    {
      mediaId: 'radio',
      title: 'Radio',
      childrenStyle: { playable: 'grid' },
      // Lieblingssender zuerst, ein beliebter Sender steht nicht doppelt da.
      items: await Promise.all([songs('lieblingssender'), songs('sender')]).then(([own, popular]) => {
        const id = (i: BrowseItem) => i.mediaId.split(/\|(.*)/s)[1];
        const mine = new Set(own.map(id));
        return [...own, ...popular.filter((i) => !mine.has(id(i)))];
      }),
    },
    {
      mediaId: 'suchen',
      title: 'Suchen',
      items: [
        ...(searchEntries.length > 0 ? [{ mediaId: 'letzte-suchen', title: 'Letzte Suchen', children: searchEntries }] : []),
        ...(await folder('erkannt', 'Erkannt')),
        ...(artistFolders.length > 0 ? [{ mediaId: 'kuenstler-az', title: 'Künstler von A bis Z', children: artistFolders }] : []),
      ],
    },
  ];
  return categories.filter((c) => c.items.length > 0);
}

let published = '';
async function publish(): Promise<void> {
  const menu = await buildCarMenu();
  const json = JSON.stringify(menu);
  if (json === published || menu.length === 0) return;
  published = json;
  TrackPlayer.setBrowseTree(menu);
}

let selections = 0;
async function select(mediaId: string): Promise<void> {
  const mine = ++selections;
  AudioPlayerService.beginCarSelection();
  const [key, id] = mediaId.slice(CAR_PREFIX.length).split(/\|(.*)/s);
  // Die Liste stand gerade noch im Menü; fehlt sie im Zwischenspeicher, darf sie einmal neu geholt werden.
  fetchBudget = Math.max(fetchBudget, 1);
  const { items, context } = await loadList(key).catch((): CarList => ({ items: [] }));
  if (mine !== selections) return;
  const item = items.find((i) => i.id === id);
  if (!item) return AudioPlayerService.failCarSelection('Nicht mehr verfügbar');
  await (playsAlone(key, item) ? AudioPlayerService.playItems([item]) : AudioPlayerService.playItems(items, items.indexOf(item), undefined, context));
}

export const AutoService = {
  /** Eine Liste im Auto hat sich geändert (z. B. Eintrag aus „Weiterhören“ entfernt): Menü sofort neu veröffentlichen. */
  refresh() {
    if (Devices) keepAwake(publish()).catch(() => undefined);
  },
  /** Einmal beim Start, nach AudioPlayerService.setup(). Ältere APKs tauchen im Auto nicht auf. */
  setup() {
    if (!Devices) return;
    TrackPlayer.addEventListener(Event.MediaItemTransition, (e) => {
      if (e.item?.mediaId?.startsWith(CAR_PREFIX)) void keepAwake(select(e.item.mediaId));
    });
    // Das Auto öffnet HomeBeat: Menü auf den neuesten Stand bringen. Das Versprechen hält die App so lange wach.
    // Das Menü braucht keinen eingerichteten Player (setBrowseTree geht an den Dienst); erst ein angetippter Eintrag richtet ihn ein.
    TrackPlayer.addEventListener(Event.BrowseRefreshRequested, () => {
      void noteStart('Android Auto');
      return publish().catch(() => undefined);
    });
    // Sonst genügt es, wenn die App verlassen wird: Vorher schaut niemand ins Auto-Menü.
    AppState.addEventListener('change', (state) => {
      if (state === 'background') keepAwake(publish()).catch(() => undefined);
    });
  },
};
