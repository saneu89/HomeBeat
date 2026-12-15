import { searchStoredTracks } from '@/database/playCacheRepo';
import { isProviderActive, PROVIDERS } from '@/providers';
import type { MusicProvider } from '@/providers/MusicProvider';
import type { ItemType, UnifiedItem } from '@/types/UnifiedItem';

import { allowedItems, playbackSettings } from './playbackSettings';
import { remoteConfig } from './RemoteConfigService';
import { mergeDuplicates, rankResults, type RankedResults } from './searchRanking';

/**
 * AggregatorService: Jede Suche läuft über alle verfügbaren Quellen gleichzeitig.
 * Sobald eine Quelle antwortet, wird neu sortiert (Rangfolge aus searchRanking.ts) und Doppeltes
 * zusammengefasst; der bereits angezeigte Top-Treffer bleibt dabei oben (pinnedTopId).
 * Einen Top-Treffer gibt es erst, wenn die Hauptquelle (YouTube Music) geantwortet hat oder ausgefallen ist –
 * sonst gewänne die schnellste Quelle, also immer die Dateien auf dem Handy.
 * Quellen ohne Schlüssel fehlen still; eine langsame oder ausgefallene Quelle hält die anderen nicht auf.
 */

const SEARCH_TIMEOUT_MS = 10_000;
const PER_SOURCE_LIMIT = 20;
const MAIN_SOURCE = 'yt';

type SearchSource = Pick<MusicProvider, 'id' | 'name' | 'supportedTypes' | 'search'>;
const DOWNLOADS: SearchSource = { id: 'local', name: 'Offline-Downloads', supportedTypes: ['track', 'mix', 'podcast_episode'], search: searchStoredTracks };

/** Im Offline-Modus nur, was auf dem Handy liegt. */
const sources = (): SearchSource[] =>
  playbackSettings.get().offlineMode ? [DOWNLOADS, ...PROVIDERS.filter((p) => p.id === 'local' && p.isAvailable())] : PROVIDERS.filter(isProviderActive);

export interface AggregateState {
  ranked: RankedResults;
  /** Quellen, die noch nicht geantwortet haben. */
  pending: number;
  /** Quellen mit Fehler (Name: Meldung) – nur für die Fehleranzeige, wenn gar nichts kam. */
  errors: string[];
}

export async function searchAll(
  query: string,
  options: { types?: ItemType[]; signal: AbortSignal; onUpdate: (state: AggregateState) => void },
): Promise<AggregateState> {
  const { types, signal, onUpdate } = options;
  const providers = sources().filter((p) => (!types || p.supportedTypes.some((t) => types.includes(t))));
  // In Quellen-Reihenfolge zusammensetzen, nicht in Antwort-Reihenfolge – sonst springt die Liste je nach Netz.
  const results: UnifiedItem[][] = providers.map(() => []);
  const errors: string[] = [];
  let pending = providers.length;
  let mainPending = providers.some((p) => p.id === MAIN_SOURCE);
  let state: AggregateState = { ranked: { intent: 'song', items: [] }, pending, errors };

  const update = () => {
    const items = allowedItems(results.flat()).filter((i) => !types || types.includes(i.type));
    const shown = state.ranked.topHit;
    // Eine Datei vom Handy wird nie festgehalten: Eine spätere Quelle kann den gesuchten Song oder Künstler noch liefern.
    const ranked = mergeDuplicates(rankResults(query, items, { pinnedTopId: shown?.source === 'local' ? undefined : shown?.id }));
    const { topHit } = ranked;
    state = {
      ranked: mainPending && topHit ? { ...ranked, topHit: undefined, items: [topHit, ...ranked.items] } : ranked,
      pending,
      errors: [...errors],
    };
    if (!signal.aborted) onUpdate(state);
  };

  await Promise.all(
    providers.map(async (provider, index) => {
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      signal.addEventListener('abort', onAbort);
      const timer = setTimeout(() => controller.abort(), remoteConfig().timeoutsMs?.search?.[provider.id] ?? SEARCH_TIMEOUT_MS);
      try {
        // Nicht jede Quelle bricht beim Signal wirklich ab (youtubei.js) – das Zeitlimit gilt trotzdem.
        const aborted = new Promise<never>((_, reject) => {
          controller.signal.addEventListener('abort', () => reject(new Error('Zeitüberschreitung')));
        });
        results[index] = await Promise.race([provider.search(query, { types, signal: controller.signal, limit: PER_SOURCE_LIMIT }), aborted]);
      } catch (e) {
        if (signal.aborted) return;
        errors.push(`${provider.name}: ${controller.signal.aborted ? 'Zeitüberschreitung' : e instanceof Error ? e.message : String(e)}`);
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        pending--;
        if (provider.id === MAIN_SOURCE) mainPending = false;
        update();
      }
    }),
  );
  return state;
}
