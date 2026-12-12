import { foldText } from '@/services/matching';
import type { UnifiedItem } from '@/types/UnifiedItem';

export type FavoriteOrder = 'added' | 'title' | 'artist';

/** `items` kommt aus der Datenbank, zuletzt hinzugefügte zuerst. */
export function sortFavorites(items: UnifiedItem[], order: FavoriteOrder): UnifiedItem[] {
  if (order === 'added') return items;
  const key = (i: UnifiedItem) => foldText(order === 'title' ? `${i.title} ${i.artist}` : `${i.artist} ${i.title}`);
  const keyed = items.map((item) => ({ item, key: key(item) }));
  return keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).map((k) => k.item);
}

/** Kopie der Liste, in der der Eintrag `from` an die Stelle `to` gerückt ist. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}
