import { router } from 'expo-router';
import { useSyncExternalStore } from 'react';

import { getFavoriteStations } from '@/database/libraryRepo';
import { forgetStarted, getRecentItems, getStartedItems, hideRecent, ownPlaylistId, type StartedItem } from '@/database/recentRepo';
import { getSetting, setSetting } from '@/database/settingsRepo';
import { TYPE_LABEL, type UnifiedItem } from '@/types/UnifiedItem';

import { albumTracks } from './albums';
import { AudioPlayerService } from './AudioPlayerService';
import { AutoService } from './AutoService';
import { isContainer, openDetail } from './details';
import { countdown, parseLayout, releasesFor, sectionTitle, shortDate, type HomeLayout, type HomeSectionId, type Release } from './home';
import { getPersonalItems } from './personalTiles';
import { allowedItems } from './playbackSettings';
import { RecommendationService, type Recommendations } from './RecommendationService';
import { openArtist } from './SuggestionService';

/** Ein Eintrag der Startseite: was er ist, die Zeile darunter und was beim Antippen passiert. */
export interface HomeEntry {
  item: UnifiedItem;
  sub: string;
  /** Anteil 0–1 („Weiterhören“). */
  progress?: number;
  onPress: () => unknown;
  /** Angekündigte Veröffentlichung: mit Glocke für die Erinnerung. */
  upcoming?: Release;
  /** „Weiterhören“ und „Kürzlich gehört“: Eintrag per Lang-Drück-Menü entfernen. */
  remove?: HomeRemoval;
}

export interface HomeRemoval {
  /** Name des Abschnitts für Menüpunkt und Meldung. */
  section: string;
  run: () => Promise<void>;
}

// Zählt Entfernungen, damit Startseite und „Alle anzeigen“ sofort neu laden.
let version = 0;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useHomeVersion = () => useSyncExternalStore(subscribe, () => version);

const removal = (id: 'recent' | 'continue', run: () => Promise<unknown>): HomeRemoval => ({
  section: sectionTitle(id),
  run: async () => {
    await run();
    version++;
    listeners.forEach((l) => l());
  },
});

/** Stelle löschen; ist die Folge noch geladen, merkt der Player sie erst nach erneutem Abspielen wieder. Auch im Auto sofort weg. */
async function forget(started: StartedItem): Promise<void> {
  const ids = await forgetStarted(started);
  AudioPlayerService.forgetPosition(ids, started.context?.type === 'audiobook' ? started.context.id : undefined);
  AutoService.refresh();
}

const LIMIT = 50;
const MIX_PREFIX = 'local:mix:';

/** Songs spielen mit den übrigen Songs der Liste, alles andere öffnet seine Seite; Sender spielen allein. */
function open(item: UnifiedItem, list: UnifiedItem[]): unknown {
  const playlist = ownPlaylistId(item);
  if (playlist) return router.push({ pathname: '/playlist/[id]', params: { id: String(playlist), name: item.title } });
  if (item.type === 'artist') return openArtist(item);
  if (isContainer(item)) return openDetail(item);
  if (item.type !== 'track') return AudioPlayerService.playItems([item]);
  const songs = list.filter((i) => i.type === 'track');
  return AudioPlayerService.playItems(songs, songs.indexOf(item));
}

const typeAndArtist = (item: UnifiedItem) =>
  ownPlaylistId(item) ? item.artist : item.type === 'track' || item.type === 'station' ? item.artist || TYPE_LABEL[item.type] : [TYPE_LABEL[item.type], item.artist].filter(Boolean).join(' • ');

const songEntries = (songs: UnifiedItem[]): HomeEntry[] => songs.map((item) => ({ item, sub: item.artist, onPress: () => open(item, songs) }));

/** Weiter ab der gemerkten Stelle, danach die übrigen Kapitel bzw. Folgen. */
async function resume({ item, context, positionSec }: StartedItem): Promise<void> {
  const tracks = context ? await albumTracks(context).catch(() => []) : [];
  const index = tracks.findIndex((t) => t.id === item.id);
  await (index < 0 ? AudioPlayerService.playItems([item], 0, positionSec, context) : AudioPlayerService.playItems(tracks, index, positionSec, context));
}

/** Alle Einträge eines Abschnitts; leer = der Abschnitt bleibt unsichtbar. */
export async function sectionEntries(id: HomeSectionId, data: Recommendations | null, now = new Date()): Promise<HomeEntry[]> {
  switch (id) {
    case 'recent': {
      const items = await getRecentItems(LIMIT);
      return items.map((item) => ({ item, sub: typeAndArtist(item), onPress: () => open(item, items), remove: removal(id, () => hideRecent(item)) }));
    }
    case 'artistReleases':
      return releasesFor(id, data?.releases ?? [], now).map((r) => ({
        item: r.item,
        sub: `${r.kind} • ${shortDate(r.date)} • ${r.item.artist}`,
        onPress: () => openDetail(r.item),
      }));
    case 'newReleases':
      return releasesFor(id, data?.releases ?? [], now).map((r) => ({
        item: r.item,
        sub: `${r.item.artist} • Weil du ${r.because} hörst`,
        onPress: () => openDetail(r.item),
      }));
    case 'upcoming':
      // Anhören geht noch nicht, deshalb zum Künstler.
      return releasesFor(id, data?.releases ?? [], now).map((r) => ({
        item: r.item,
        sub: `${shortDate(r.date)} • ${countdown(r.date, now)} • ${r.item.artist}`,
        upcoming: r,
        onPress: () => openArtist({ ...r.item, id: `import:artist:${r.item.artist}`, type: 'artist', title: r.item.artist }),
      }));
    case 'recommended':
      return [
        ...(data?.mixes ?? []).map((m): HomeEntry => ({
          item: { id: MIX_PREFIX + m.name, type: 'playlist', title: `Mix: ${m.name}`, artist: '', artworkUrl: m.songs[0]?.artworkUrl, source: 'local', isLive: false, isExplicit: false },
          sub: `${m.songs.length} Songs`,
          onPress: () => router.push({ pathname: '/home/[id]', params: { id: 'mix', name: m.name } }),
        })),
        ...songEntries(allowedItems(data?.songs ?? [])),
      ];
    case 'rediscover':
      return songEntries(await getPersonalItems('rediscover', LIMIT, now.getTime()));
    case 'stations':
      return (await getFavoriteStations()).map((item) => ({ item, sub: item.artist, onPress: () => AudioPlayerService.playItems([item]) }));
    case 'continue':
      return (await getStartedItems(LIMIT)).map((s) => ({
        item: s.item,
        sub: s.context?.title ?? s.item.artist,
        progress: Math.min(1, s.positionSec / s.durationSec),
        onPress: () => resume(s),
        remove: removal(id, () => forget(s)),
      }));
  }
}

export interface HomeSection {
  id: HomeSectionId;
  entries: HomeEntry[];
}

export const getHomeLayout = async (): Promise<HomeLayout> => parseLayout(await getSetting('home'));
export const setHomeLayout = (layout: HomeLayout) => setSetting('home', JSON.stringify(layout));

/** Sichtbare Abschnitte mit Inhalt, in der eingestellten Reihenfolge; ohne Netz aus dem letzten Stand. */
export async function loadHome(): Promise<HomeSection[]> {
  const [{ order, hidden }, data] = await Promise.all([getHomeLayout(), RecommendationService.get()]);
  const sections = await Promise.all(order.filter((id) => !hidden.includes(id)).map(async (id) => ({ id, entries: await sectionEntries(id, data) })));
  return sections.filter((s) => s.entries.length > 0);
}

/** „Alle anzeigen“ bzw. Songs eines Mixes. */
export async function loadHomeList(id: string, mix?: string): Promise<HomeEntry[]> {
  const data = await RecommendationService.get();
  if (id === 'mix') return songEntries(allowedItems(data?.mixes.find((m) => m.name === mix)?.songs ?? []));
  return sectionEntries(id as HomeSectionId, data);
}
