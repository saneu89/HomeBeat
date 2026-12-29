import { useSyncExternalStore } from 'react';

/**
 * Private Sitzung: Verlauf und letzte Suchen werden nicht gespeichert.
 * Nur im Speicher – endet mit dem Schließen der App (so steht es auch in der Einstellung).
 */
let active = false;
const listeners = new Set<() => void>();

export const privateSession = {
  get: () => active,
  set(on: boolean) {
    active = on;
    listeners.forEach((l) => l());
  },
  /** Für Dienste ohne Oberfläche (z. B. Fehlerberichte). */
  subscribe: (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function usePrivateSession(): boolean {
  return useSyncExternalStore(subscribe, privateSession.get);
}
