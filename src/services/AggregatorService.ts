import { isProviderActive, PROVIDERS } from '@/providers';
import type { ItemType, UnifiedItem } from '@/types/UnifiedItem';

import { remoteConfig } from './RemoteConfigService';
import { mergeDuplicates, rankResults, type RankedResults } from './searchRanking';

/**
 * AggregatorService: Jede Suche läuft über alle verfügbaren Quellen gleichzeitig.
 * Sobald eine Quelle antwortet, wird neu sortiert (Rangfolge aus searchRanking.ts) und Doppeltes
 * zusammengefasst; der bereits angezeigte Top-Treffer bleibt dabei oben (pinnedTopId).
 * Quellen ohne Schlüssel fehlen still; eine langsame oder ausgefallene Quelle hält die anderen nicht auf.
 */

const SEARCH_TIMEOUT_MS = 10_000;
const PER_SOURCE_LIMIT = 20;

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
  const providers = PROVIDERS.filter((p) => isProviderActive(p) && (!types || p.supportedTypes.some((t) => types.includes(t))));
  // In Quellen-Reihenfolge zusammensetzen, nicht in Antwort-Reihenfolge – sonst springt die Liste je nach Netz.
  const results: UnifiedItem[][] = providers.map(() => []);
  const errors: string[] = [];
  let pending = providers.length;
  let state: AggregateState = { ranked: { intent: 'song', items: [] }, pending, errors };

  const update = () => {
    const items = results.flat().filter((i) => !types || types.includes(i.type));
    const ranked = mergeDuplicates(rankResults(query, items, { pinnedTopId: state.ranked.topHit?.id }));
    state = { ranked, pending, errors: [...errors] };
    if (!signal.aborted) onUpdate(state);
  };

  await Promise.all(
    providers.map(async (provider, index) => {
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      signal.addEventListener('abort', onAbort);
      const timer = setTimeout(() => controller.abort(), remoteConfig().timeoutsMs?.search?.[provider.id] ?? SEARCH_TIMEOUT_MS);
      try {
        results[index] = await provider.search(query, { types, signal: controller.signal, limit: PER_SOURCE_LIMIT });
      } catch (e) {
        if (signal.aborted) return;
        errors.push(`${provider.name}: ${controller.signal.aborted ? 'Zeitüberschreitung' : e instanceof Error ? e.message : String(e)}`);
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        pending--;
        update();
      }
    }),
  );
  return state;
}
