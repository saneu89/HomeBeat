import { isProviderActive, PROVIDERS } from '@/providers';
import type { MusicProvider } from '@/providers/MusicProvider';
import type { UnifiedItem } from '@/types/UnifiedItem';

import { bestMatch, primaryArtist, SAME_SONG_SCORE } from './matching';
import type { StreamAttempt } from './streams/types';

/**
 * Qualität „Beste“: derselbe Song verlustfrei (FLAC) bei Jamendo oder im Internet Archive.
 * Gefragt wird einmal je Künstler nach allem, was es dort von ihm gibt. Die meisten bekannten Künstler fehlen dort;
 * das merkt sich die App bis zum Schließen, danach kostet es keine Zeit mehr.
 * Gewartet wird auf die Antwort nur ohne Hörer (nächster Song, Downloads); der angetippte Song startet sofort.
 */
const TIMEOUT_MS = 3000;
const known = new Map<string, Promise<UnifiedItem[]>>();
/** Schon eingetroffene Antworten. */
const answered = new Map<string, UnifiedItem[]>();

function tracksOf(provider: MusicProvider, artist: string, wait: boolean): Promise<UnifiedItem[]> | UnifiedItem[] {
  const key = `${provider.id}|${primaryArtist(artist)}`;
  let hit = known.get(key);
  if (!hit) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    hit = provider.losslessTracks!(artist, controller.signal).finally(() => clearTimeout(timer));
    known.set(key, hit);
    hit.then(
      (tracks) => answered.set(key, tracks),
      () => known.delete(key), // Netzfehler: beim nächsten Song erneut versuchen
    );
  }
  return wait ? hit.catch(() => []) : (answered.get(key) ?? []);
}

export async function losslessAttempts(item: UnifiedItem, wait: boolean): Promise<{ key: string; item: UnifiedItem; attempt: StreamAttempt }[]> {
  if (item.type !== 'track' || !item.artist) return [];
  const providers = PROVIDERS.filter((p) => p.losslessTracks && p.id !== item.source && isProviderActive(p));
  const found = await Promise.all(
    providers.map(async (p) => {
      const match = bestMatch(item, await tracksOf(p, item.artist, wait), SAME_SONG_SCORE);
      const attempt = match && p.streamAttempts?.(match, 'best')[0];
      return attempt ? [{ key: `flac:${attempt.key}`, item: match, attempt }] : [];
    }),
  );
  return found.flat();
}
