import { useCallback, useEffect, useRef, useState } from 'react';

import type { UnifiedItem } from '@/types/UnifiedItem';
import { errorText } from '@/utils/errorText';

/** Liefert je Aufruf von next() eine Seite (AsyncGenerator oder eigenes Objekt). */
export type Pager = Pick<AsyncIterator<UnifiedItem[], void, void>, 'next' | 'return'>;

type Status = 'loading' | 'idle' | 'done' | 'error';
type Pull = 'more' | 'done' | 'error';

/**
 * Nachladbare Liste. `createPager` muss stabil sein (useCallback); ändert es sich (z. B. anderer Filter),
 * beginnt die Liste von vorn und Antworten der alten Abfrage werden verworfen.
 */
export function usePagedList(createPager: () => Pager) {
  const [items, setItems] = useState<UnifiedItem[]>([]);
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState<string | null>(null);
  const pager = useRef<Pager | null>(null);
  const loaded = useRef<UnifiedItem[]>([]);
  const pending = useRef<Promise<Pull> | null>(null);

  const fail = useCallback((e: unknown) => {
    setError(errorText(e));
    setStatus('error');
  }, []);

  /** Nächste nicht leere Seite holen. Gleichzeitige Aufrufe teilen sich denselben Abruf. */
  const pull = useCallback((): Promise<Pull> => {
    if (pending.current) return pending.current;
    const source = pager.current;
    if (!source) return Promise.resolve('done');
    const run = (async (): Promise<Pull> => {
      setStatus('loading');
      setError(null);
      try {
        for (;;) {
          const page = await source.next();
          if (source !== pager.current) return 'done';
          if (page.done) {
            setStatus('done');
            return 'done';
          }
          if (page.value.length > 0) {
            loaded.current = [...loaded.current, ...page.value];
            setItems(loaded.current);
            setStatus('idle');
            return 'more';
          }
        }
      } catch (e) {
        if (source === pager.current) fail(e);
        return 'error';
      } finally {
        if (source === pager.current) pending.current = null;
      }
    })();
    pending.current = run;
    return run;
  }, [fail]);

  const restart = useCallback(() => {
    void pager.current?.return?.();
    pager.current = null;
    loaded.current = [];
    pending.current = null;
    setItems([]);
    try {
      pager.current = createPager();
    } catch (e) {
      fail(e);
      return;
    }
    void pull();
  }, [createPager, fail, pull]);

  useEffect(() => {
    restart();
    return () => {
      void pager.current?.return?.();
      pager.current = null;
    };
  }, [restart]);

  /** Für „Alle abspielen“: restliche Seiten laden, dann die vollständige Liste. */
  const loadAll = useCallback(async () => {
    let r: Pull = 'more';
    while (r === 'more') r = await pull();
    if (r === 'error') throw new Error('Nicht alle Songs konnten geladen werden.');
    return loaded.current;
  }, [pull]);

  return { items, status, error, pull, restart, loadAll };
}
