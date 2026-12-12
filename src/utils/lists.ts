import type { LocalTrack } from '@/services/localMusic';
import type { UnifiedItem } from '@/types/UnifiedItem';

import { sortByName, type NameOrder } from './sortName';

export type FavoriteOrder = 'added' | 'title' | 'titleDesc' | 'artist' | 'artistDesc';

/** `items` kommt aus der Datenbank, zuletzt hinzugefügte zuerst. */
export function sortFavorites(items: UnifiedItem[], order: FavoriteOrder): UnifiedItem[] {
  if (order === 'added') return items;
  const title = (i: UnifiedItem) => i.title;
  const artist = (i: UnifiedItem) => i.artist;
  const names = order === 'title' || order === 'titleDesc' ? [title, artist] : [artist, title];
  return sortByName(items, order === 'title' || order === 'artist' ? 'name' : 'nameDesc', ...names);
}

/** Kopie der Liste, in der der Eintrag `from` an die Stelle `to` gerückt ist. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

export type LocalField = 'title' | 'artist' | 'album' | 'folder';

export const LOCAL_FIELDS: readonly { label: string; order: LocalField }[] = [
  { label: 'Titel', order: 'title' },
  { label: 'Künstler', order: 'artist' },
  { label: 'Album', order: 'album' },
  { label: 'Ordner', order: 'folder' },
];

/** Eigene Musikdateien sortieren; innerhalb eines Albums nach Titelnummer, innerhalb eines Ordners nach Dateiname. */
export function sortLocal(items: readonly LocalTrack[], field: LocalField, order: NameOrder): LocalTrack[] {
  const title = (t: LocalTrack) => t.title;
  const album = (t: LocalTrack) => t.album ?? '';
  const names = {
    title: [title, (t: LocalTrack) => t.artist],
    artist: [(t: LocalTrack) => t.artist, title],
    album: [album, (t: LocalTrack) => String(t.trackNo), title],
    folder: [(t: LocalTrack) => t.folder, (t: LocalTrack) => t.fileName],
  }[field];
  return sortByName(items, order, ...names);
}
