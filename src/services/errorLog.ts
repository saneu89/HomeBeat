/**
 * Letzte Abspielfehler, Unterbrechungen und Ladezeiten für Einstellungen → Diagnose und „Feedback senden“.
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
const starts: PlaybackErrorEntry[] = [];

function add(list: PlaybackErrorEntry[], entry: Omit<PlaybackErrorEntry, 'at'>): PlaybackErrorEntry {
  const added = { ...entry, at: Date.now() };
  list.unshift(added);
  list.length = Math.min(list.length, MAX);
  return added;
}

/** Liefert den Eintrag, damit sich der Ausgang einer Unterbrechung nachtragen lässt. */
export const logPlaybackError = (entry: Omit<PlaybackErrorEntry, 'at'>) => add(entries, entry);

/** Ein Song hat angefangen: wie lange es gedauert hat und womit. */
export const logStart = (entry: Omit<PlaybackErrorEntry, 'at'>) => add(starts, entry);

export const recentStarts = (): readonly PlaybackErrorEntry[] => starts;

export function recentPlaybackErrors(): readonly PlaybackErrorEntry[] {
  return entries;
}

/** Als Text für Berichte; leer, wenn nichts gespielt wurde. */
export const playbackErrorLines = (): string[] => [...lines('Letzte Abspielfehler:', entries), ...lines('Ladezeiten:', starts)];

function lines(title: string, list: PlaybackErrorEntry[]): string[] {
  if (list.length === 0) return [];
  return [
    title,
    ...list.flatMap((e) => [`${new Date(e.at).toLocaleString('de-DE')} – ${e.song}: ${e.message}`, ...e.details.map((d) => `  ${d}`)]),
  ];
}
