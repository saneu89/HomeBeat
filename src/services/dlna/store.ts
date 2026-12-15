import { useSyncExternalStore } from 'react';

import type { DlnaDevice } from './protocol';

/** Gefundene DLNA-Geräte und Verbindung; gesteuert wird in DlnaService. */
interface DlnaState {
  state: 'none' | 'connecting' | 'connected';
  device: DlnaDevice | null;
  devices: DlnaDevice[];
}
let state: DlnaState = { state: 'none', device: null, devices: [] };
const listeners = new Set<() => void>();

export const dlnaStore = {
  get: () => state,
  set(patch: Partial<DlnaState>) {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
export const useDlna = () => useSyncExternalStore(dlnaStore.subscribe, dlnaStore.get);

/** Der Ton läuft auf einem DLNA-Gerät (Handy spielt stumm mit); solche Geräte können kein Opus und kein HLS. */
export const isDlna = () => state.state === 'connected';
