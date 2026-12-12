import { router } from 'expo-router';

import { getProvider } from '@/providers';
import type { ItemType, UnifiedItem } from '@/types/UnifiedItem';

import { albumTracks } from './albums';
import { htmlToText, parseChapters, type Chapter } from './chapters';

/** Einträge, die selbst nur Behälter sind: Die Detailseite zeigt ihre Titel. */
const CONTAINERS: ReadonlySet<ItemType> = new Set(['album', 'playlist', 'audiobook', 'podcast']);

/** Hörbuch-Kapitel haben denselben Typ wie das Hörbuch, ihre ID enthält aber zusätzlich die Datei. */
export const isContainer = (item: UnifiedItem) => CONTAINERS.has(item.type) && !(item.type === 'audiobook' && item.id.includes('/'));

/** Geöffnete Einträge; als Seitenparameter reicht die ID (Cover-Adressen mit „%“ überstehen Parameter nicht sicher). */
const opened = new Map<string, UnifiedItem>();

/** Detailseite für Album, Playlist, Hörbuch, Podcast oder Einzelaufnahme. */
export function openDetail(item: UnifiedItem) {
  opened.set(item.id, item);
  router.push({ pathname: '/detail', params: { id: item.id } });
}

export const openedItem = (id: string) => opened.get(id);

export interface Detail {
  tracks: UnifiedItem[];
  /** true = eine durchgehende Aufnahme: keine Titelliste, höchstens Zeitmarken. */
  single: boolean;
  description: string;
  chapters: Chapter[];
}

export async function loadDetail(item: UnifiedItem): Promise<Detail> {
  const [tracks, html] = await Promise.all([
    isContainer(item) ? albumTracks(item) : [item],
    // Ohne Beschreibung bleibt die Seite benutzbar.
    getProvider(item.source)?.getDescription?.(item).catch(() => '') ?? '',
  ]);
  const description = htmlToText(html);
  const single = !isContainer(item) || (item.source === 'archive' && tracks.length === 1);
  return { tracks, single, description, chapters: single ? parseChapters(description, tracks[0]?.durationSec) : [] };
}
