import * as Haptics from 'expo-haptics';
import { useEffect, useSyncExternalStore } from 'react';

import { isFavorite, toggleFavorite } from '@/database/trackRepo';
import type { UnifiedItem } from '@/types/UnifiedItem';

/** Favoriten-Status mit Zwischenspeicher, damit alle Herz-Symbole synchron bleiben. */
const known = new Map<string, boolean>();
const listeners = new Set<() => void>();
let version = 0;
const emit = () => listeners.forEach((l) => l());

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

async function load(id: string) {
  if (known.has(id)) return;
  const fav = await isFavorite(id);
  known.set(id, fav);
  emit();
}

export async function toggleFavoriteItem(item: UnifiedItem): Promise<boolean> {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
  const now = await toggleFavorite(item);
  known.set(item.id, now);
  version++;
  emit();
  return now;
}

/** Liefert, ob der Eintrag ein Favorit ist (undefined = wird noch geladen). */
export function useIsFavorite(itemId: string | undefined): boolean | undefined {
  useEffect(() => {
    if (itemId) load(itemId).catch(() => undefined);
  }, [itemId]);
  return useSyncExternalStore(subscribe, () => (itemId ? known.get(itemId) : undefined));
}

/** Für Dienste: meldet jede Änderung an Favoriten und Lieblingssendern, nicht das bloße Nachladen eines Herz-Symbols. */
export function onFavoritesChanged(listener: () => void) {
  let seen = version;
  return subscribe(() => {
    if (seen === version) return;
    seen = version;
    listener();
  });
}

/** Zählt jede Änderung an Favoriten und Lieblingssendern – Listen laden damit neu. */
export const useFavoritesVersion = () => useSyncExternalStore(subscribe, () => version);

/** Nach Massenänderungen (z. B. Import) den Zwischenspeicher verwerfen. */
export function resetFavoritesCache() {
  known.clear();
  version++;
  emit();
}
