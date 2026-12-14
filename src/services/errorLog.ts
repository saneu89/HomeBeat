/**
 * Letzte Abspielfehler für Einstellungen → Diagnose und „Feedback senden“.
 * shortcut: nur im Speicher (weg nach dem Schließen der App); eigene Tabelle, falls Tester ältere Fehler brauchen.
 */
export interface PlaybackErrorEntry {
  at: number;
  song: string;
  message: string;
  details: string[];
}

const MAX = 20;
const entries: PlaybackErrorEntry[] = [];

export function logPlaybackError(entry: Omit<PlaybackErrorEntry, 'at'>): void {
  entries.unshift({ ...entry, at: Date.now() });
  entries.length = Math.min(entries.length, MAX);
}

export function recentPlaybackErrors(): readonly PlaybackErrorEntry[] {
  return entries;
}

/** Als Text für Berichte; leer, wenn es keine Fehler gab. */
export function playbackErrorLines(): string[] {
  if (entries.length === 0) return [];
  return [
    'Letzte Abspielfehler:',
    ...entries.flatMap((e) => [`${new Date(e.at).toLocaleString('de-DE')} – ${e.song}: ${e.message}`, ...e.details.map((d) => `  ${d}`)]),
  ];
}
