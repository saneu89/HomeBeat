import TrackPlayer, { Event, type BrowseCategory, type BrowseItem } from '@rntp/player';
import { AppState } from 'react-native';

import { readCache, writeCache } from '@/database/cacheRepo';
import { listDownloadItems } from '@/database/downloadRepo';
import { getFavoriteStations, getFavoriteTracks } from '@/database/libraryRepo';
import { getPlaylistEntries, listPlaylists } from '@/database/playlistRepo';
import { ownPlaylistItem } from '@/database/recentRepo';
import { stationPager } from '@/providers/radiobrowser';
import type { UnifiedItem } from '@/types/UnifiedItem';

import Devices from '../../modules/devices/index';
import { AudioPlayerService, CAR_PLACEHOLDER, CAR_PREFIX } from './AudioPlayerService';
import { keepAwake } from './background';
import { DownloadService } from './DownloadService';
import { getLocalMusic } from './localMusic';
import { allowedItems, playbackSettings } from './playbackSettings';
import { DEFAULT_FILTER } from './radioView';
import { RecommendationService } from './RecommendationService';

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
const STATIONS_KEY = 'auto:sender';
const STATIONS_TTL_MS = 24 * 60 * 60 * 1000;

interface CarList {
  items: UnifiedItem[];
  /** Für „Kürzlich gehört“. */
  context?: UnifiedItem;
}

/** Beliebte Sender, einmal am Tag neu; ohne Netz der letzte Stand. */
async function popularStations(): Promise<UnifiedItem[]> {
  const cached = await readCache<UnifiedItem[]>(STATIONS_KEY).catch(() => null);
  if (cached && Date.now() - cached.fetchedAt < STATIONS_TTL_MS) return cached.value;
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

/** Alle Einträge einer Liste. Schlüssel: songs, mix:<Name>, favoriten, playlist:<ID>, downloads, handy, lieblingssender, sender. */
async function loadList(key: string): Promise<CarList> {
  const [kind, arg = ''] = key.split(/:(.*)/s);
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
    default:
      return { items: [] };
  }
}

const isStationList = (key: string) => key === 'lieblingssender' || key === 'sender';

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
const folder = async (key: string, title: string, artist?: string): Promise<BrowseItem[]> => {
  const children = await songs(key);
  return children.length > 0 ? [{ mediaId: key, title, artist, artworkUrl: children[0].artworkUrl, children }] : [];
};

/** Android Auto zeigt oben höchstens vier Bereiche, deshalb stecken Playlists, Downloads und eigene Dateien in „Bibliothek“. */
export async function buildCarMenu(): Promise<BrowseCategory[]> {
  const [mixes, playlists] = await Promise.all([
    RecommendationService.get().then((r) => r?.mixes ?? [], () => []),
    listPlaylists().catch(() => []),
  ]);
  const playlistFolders = (await Promise.all(playlists.slice(0, MAX_FOLDERS).map((p) => folder(`playlist:${p.id}`, `${p.icon} ${p.name}`)))).flat();
  const categories: BrowseCategory[] = [
    {
      mediaId: 'fuer-dich',
      title: 'Für dich',
      childrenStyle: { browsable: 'grid', playable: 'list' },
      items: [...(await Promise.all(mixes.map((m) => folder(`mix:${m.name}`, `Mix: ${m.name}`)))).flat(), ...(await songs('songs'))],
    },
    { mediaId: 'tab-favoriten', title: 'Favoriten', items: await songs('favoriten') },
    {
      mediaId: 'bibliothek',
      title: 'Bibliothek',
      items: [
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
  const { items, context } = await loadList(key).catch((): CarList => ({ items: [] }));
  if (mine !== selections) return;
  const item = items.find((i) => i.id === id);
  if (!item) return AudioPlayerService.failCarSelection('Nicht mehr verfügbar');
  await (isStationList(key) ? AudioPlayerService.playItems([item]) : AudioPlayerService.playItems(items, items.indexOf(item), undefined, context));
}

export const AutoService = {
  /** Einmal beim Start, nach AudioPlayerService.setup(). Ältere APKs tauchen im Auto nicht auf. */
  setup() {
    if (!Devices) return;
    TrackPlayer.addEventListener(Event.MediaItemTransition, (e) => {
      if (e.item?.mediaId?.startsWith(CAR_PREFIX)) void keepAwake(select(e.item.mediaId));
    });
    // Das Auto öffnet HomeBeat: Menü auf den neuesten Stand bringen. Das Versprechen hält die App so lange wach.
    TrackPlayer.addEventListener(Event.BrowseRefreshRequested, () => publish().catch(() => undefined));
    // Sonst genügt es, wenn die App verlassen wird: Vorher schaut niemand ins Auto-Menü.
    AppState.addEventListener('change', (state) => {
      if (state === 'background') keepAwake(publish()).catch(() => undefined);
    });
  },
};
