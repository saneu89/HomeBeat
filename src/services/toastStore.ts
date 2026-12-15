import { useSyncExternalStore } from 'react';

/** Kurze Hinweise („Toast“) – auch aus Diensten ohne UI heraus nutzbar. */
export interface ToastAction {
  label: string;
  onPress: () => void;
}

let message: { id: number; text: string; action?: ToastAction } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let counter = 0;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());

export const toast = {
  show(text: string, durationMs = 2600, action?: ToastAction) {
    message = { id: ++counter, text, action };
    clearTimeout(timer);
    timer = setTimeout(() => {
      message = null;
      emit();
    }, durationMs);
    emit();
  },
  hide() {
    clearTimeout(timer);
    message = null;
    emit();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get: () => message,
};

export function useToastMessage() {
  return useSyncExternalStore(toast.subscribe, toast.get);
}
