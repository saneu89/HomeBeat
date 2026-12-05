import type { SourceId } from '@/types/UnifiedItem';

import { archiveProvider } from './archive';
import { audiusProvider } from './audius';
import { hearthisProvider } from './hearthis';
import { jamendoProvider } from './jamendo';
import { jiosaavnProvider } from './jiosaavn';
import type { MusicProvider } from './MusicProvider';
import { openverseProvider } from './openverse';
import { podcastIndexProvider } from './podcastindex';
import { radioBrowserProvider } from './radiobrowser';
import { librivoxProvider } from './librivox';
import { soundcloudProvider } from './soundcloud';
import { youtubeMusicProvider } from './youtube';

/**
 * Alle Musikquellen. Es gibt bewusst keine Einstellung zum An-/Abschalten oder Sortieren:
 * Jede Quelle ist immer aktiv; Quellen ohne Schlüssel melden isAvailable() = false.
 */
export const PROVIDERS: readonly MusicProvider[] = [
  youtubeMusicProvider,
  soundcloudProvider,
  audiusProvider,
  jamendoProvider,
  archiveProvider,
  openverseProvider,
  librivoxProvider,
  podcastIndexProvider,
  hearthisProvider,
  jiosaavnProvider,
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
