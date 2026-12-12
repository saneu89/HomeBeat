import { markUnresolved, nextUnmatched, replaceTrack, retryUnresolved } from '@/database/importRepo';
import { getMatchProviders } from '@/providers';
import type { UnifiedItem } from '@/types/UnifiedItem';

import { resetFavoritesCache } from './favoritesStore';
import { bestMatch } from './matching';
import { playlistSheets } from './playlistStore';

/**
 * Sucht im Hintergrund zu jedem importierten Song die passende Aufnahme (Cover, Dauer, Quelle), einen nach dem
 * anderen. Abspielbar sind die Songs auch vorher: Dann sucht der StreamResolver beim Antippen.
 * Ohne Netz hört die Suche auf und geht beim nächsten App-Start weiter.
 */

const SEARCH_TIMEOUT_MS = 10_000;
/** So oft laden offene Listen während der Suche neu. */
const REFRESH_EVERY = 10;

/** null = nirgends gefunden. Wirft, wenn die Hauptquelle nicht antwortet – „nicht gefunden“ wäre dann gelogen. */
async function findSource(item: UnifiedItem): Promise<UnifiedItem | null> {
  const providers = getMatchProviders();
  if (providers[0]?.id !== 'yt') throw new Error('YouTube Music ist abgeschaltet.');
  for (const provider of providers) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
    try {
      const results = await provider.search(`${item.artist} ${item.title}`, { types: ['track'], signal: controller.signal, limit: 15 });
      const match = bestMatch(item, results);
      if (match) return match;
    } catch (e) {
      if (provider.id === 'yt') throw e;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

let running = false;

const refresh = () => {
  resetFavoritesCache();
  playlistSheets.changed();
};

export async function matchImports(): Promise<void> {
  if (running) return;
  running = true;
  let done = 0;
  try {
    for (let item = await nextUnmatched(); item; item = await nextUnmatched()) {
      const found = await findSource(item);
      if (found) await replaceTrack(item.id, found);
      else await markUnresolved(item.id);
      if (++done % REFRESH_EVERY === 0) refresh();
    }
  } catch {
    // Kein Netz oder YouTube antwortet nicht: beim nächsten Start weiter.
  } finally {
    running = false;
    if (done > 0) refresh();
  }
}

export async function retryImports(): Promise<void> {
  await retryUnresolved();
  refresh();
  await matchImports();
}
