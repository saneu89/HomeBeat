import { useSyncExternalStore } from 'react';

import Devices, { type CastState } from '../../modules/devices/index';

/** Google Cast: gefundene Geräte und Verbindung. Den Ton übergibt @rntp/player, siehe AudioPlayerService. */
let state: CastState = { available: Devices !== null, state: 'none', device: null, devices: [] };
const listeners = new Set<() => void>();

Devices?.addListener('onCastChange', (next) => {
  state = next;
  listeners.forEach((l) => l());
});

export const castStore = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
export const useCast = () => useSyncExternalStore(castStore.subscribe, castStore.get);

/** Lautsprecher und Fernseher können weder Dateien vom Handy abspielen noch Adressen, die Anmelde-Angaben brauchen. */
export const isCasting = () => state.state === 'connected';
