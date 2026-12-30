import * as Haptics from 'expo-haptics';
import { useSyncExternalStore } from 'react';

import type { UnifiedItem } from '@/types/UnifiedItem';

import { DownloadService } from './DownloadService';
import type { HomeRemoval } from './HomeService';

/**
 * Steuert die Playlist-Fenster (liegen einmal im RootLayout, damit Suche, Listen und Player sie öffnen können)
 * und meldet Änderungen, damit Bibliothek und Playlist-Seite neu laden.
 */
export type PlaylistSheet =
  | { kind: 'menu'; item: UnifiedItem; remove?: HomeRemoval }
  | { kind: 'add'; item: UnifiedItem }
  | { kind: 'create'; preselect?: UnifiedItem }
  | { kind: 'plus' } | null;

let sheet: PlaylistSheet = null;
let version = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const playlistSheets = {
  /** Lang-Drück-Menü eines Songs oder Künstlers. */
  openMenu(item: UnifiedItem, remove?: HomeRemoval) {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    sheet = { kind: 'menu', item, remove };
    emit();
  },
  openAdd(item: UnifiedItem) {
    sheet = { kind: 'add', item };
    emit();
  },
  openCreate(preselect?: UnifiedItem) {
    sheet = { kind: 'create', preselect };
    emit();
  },
  /** „+“ in der Bibliothek. */
  openPlus() {
    sheet = { kind: 'plus' };
    emit();
  },
  close() {
    sheet = null;
    emit();
  },
  /** Nach jeder Änderung an Playlists aufrufen. */
  changed() {
    version++;
    emit();
    DownloadService.syncPlaylists().catch(() => undefined);
  },
};

export const usePlaylistSheet = () => useSyncExternalStore(subscribe, () => sheet);
export const usePlaylistsVersion = () => useSyncExternalStore(subscribe, () => version);

/** Nur einzelne Songs/Folgen/DJ-Sets – keine Alben, Künstler oder Live-Sender. */
export const canAddToPlaylist = (item: UnifiedItem) =>
  !item.isLive && (item.type === 'track' || item.type === 'mix' || item.type === 'podcast_episode');

/** Für `onLongPress` in Listen: öffnet das Menü eines Songs oder Künstlers; mit `remove` (Startseite) für jeden Eintrag. */
export const longPressMenu = (item: UnifiedItem, remove?: HomeRemoval) =>
  remove || canAddToPlaylist(item) || item.type === 'artist' ? () => playlistSheets.openMenu(item, remove) : undefined;
