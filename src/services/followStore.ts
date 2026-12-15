import { useSyncExternalStore } from 'react';

import { addFollowedArtist, listFollowedArtists, removeFollowedArtists, type FollowedArtist } from '@/database/artistRepo';
import type { UnifiedItem } from '@/types/UnifiedItem';
import { errorText } from '@/utils/errorText';

import { foldText } from './matching';
import { toast } from './toastStore';

/** Lieblingskünstler: Liste im Speicher, damit „Folge ich“ überall sofort stimmt. null = noch nicht geladen. */
let artists: FollowedArtist[] | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

export const followStore = {
  get: () => artists,
  subscribe(listener: () => void) {
    listeners.add(listener);
    void followStore.load();
    return () => listeners.delete(listener);
  },
  load: () => (loading ??= followStore.reload()),
  /** Nach Import oder Wiederherstellen einer Sicherung. */
  async reload(): Promise<void> {
    try {
      artists = await listFollowedArtists();
      listeners.forEach((l) => l());
    } catch {
      loading = null; // beim nächsten Mal erneut versuchen
    }
  },
};

/**
 * Derselbe Künstler: gleiche ID, oder gleicher Name, wenn höchstens einer der Einträge von YouTube stammt
 * (Deezer-Vorschlag, Import). Zwei YouTube-Künstler gleichen Namens bleiben verschieden.
 */
export function followedAs(artist: UnifiedItem, list = artists ?? []): UnifiedItem[] {
  const name = foldText(artist.title);
  return list
    .map((a) => a.item)
    .filter((i) => i.id === artist.id || (foldText(i.title) === name && !(i.source === 'yt' && artist.source === 'yt')));
}

/** „Folgen“ ↔ „Folge ich“ mit Meldung; Entfolgen lässt sich rückgängig machen. */
export async function toggleFollow(artist: UnifiedItem): Promise<void> {
  try {
    await followStore.load();
    const before = (artists ?? []).filter((a) => followedAs(artist).includes(a.item));
    if (before.length === 0) {
      await addFollowedArtist(artist);
      toast.show(`Du folgst jetzt ${artist.title}`);
    } else {
      await removeFollowedArtists(before.map((a) => a.item.id));
      toast.show(`Du folgst ${artist.title} nicht mehr`, 5000, {
        label: 'Rückgängig',
        onPress: async () => {
          for (const a of before) await addFollowedArtist(a.item, a.addedAt);
          await followStore.reload();
        },
      });
    }
    await followStore.reload();
  } catch (e) {
    toast.show(`Ändern fehlgeschlagen: ${errorText(e)}`, 4000);
  }
}

export const useFollowedArtists = () => useSyncExternalStore(followStore.subscribe, followStore.get);
export function useIsFollowed(artist: UnifiedItem | undefined | null): boolean {
  const list = useFollowedArtists();
  return !!artist && !!list && followedAs(artist, list).length > 0;
}
