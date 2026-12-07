import type { SourceId } from '@/types/UnifiedItem';

import { audiusProvider } from './audius';
import { deezerProvider } from './deezer';
import { jiosaavnProvider } from './jiosaavn';
import type { MusicProvider } from './MusicProvider';
import { radioBrowserProvider } from './radiobrowser';
import { soundcloudProvider } from './soundcloud';
import { youtubeMusicProvider } from './youtube';

/**
 * Alle Musikquellen. Es gibt bewusst keine Einstellung zum An-/Abschalten oder Sortieren:
 * Jede Quelle ist immer aktiv; Quellen ohne Schlüssel melden isAvailable() = false.
 */
export const PROVIDERS: readonly MusicProvider[] = [
  youtubeMusicProvider,
  jiosaavnProvider,
  soundcloudProvider,
  audiusProvider,
  deezerProvider,
  radioBrowserProvider,
];

/**
 * Reihenfolge für das Auflösen von Songs ohne eigenen Stream (Abschnitt 2, StreamResolver):
 * YouTube Music, dann JioSaavn, SoundCloud, Audius – soweit vorhanden.
 */
export const MATCH_ORDER: readonly SourceId[] = ['yt', 'jiosaavn', 'sc', 'audius'];

export function getProvider(source: SourceId): MusicProvider | undefined {
  return PROVIDERS.find((p) => p.id === source && p.isAvailable());
}

export function getMatchProviders(): MusicProvider[] {
  return MATCH_ORDER.map((id) => getProvider(id)).filter((p): p is MusicProvider => !!p && !!p.canResolveMatches);
}
