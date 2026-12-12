import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

/**
 * Lädt, sobald der Bildschirm sichtbar wird, und erneut bei jeder neuen `version` (Änderungszähler eines Stores).
 * Nicht `useCallback(…, [version])` im Bildschirm nutzen: Der React Compiler entfernt Abhängigkeiten,
 * die die Funktion nicht liest, und die Liste bliebe nach einer Änderung stehen.
 */
export function useReload(load: () => void, version: number | string) {
  'use no memo';
  useFocusEffect(useCallback(() => load(), [load, version]));
}
