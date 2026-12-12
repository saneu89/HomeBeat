import type { UnifiedItem } from '@/types/UnifiedItem';

import { sortByName } from './sortName';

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
