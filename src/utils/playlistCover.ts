/** Bild einer eigenen Playlist (v9.3, Block 5). Rein, ohne Datenbank und Dateien. */
export type CoverKind = 'first' | 'icon' | 'image';

export interface PlaylistCover {
  kind: CoverKind;
  /** Emoji; gezeigt bei 'icon', bleibt bei den anderen Arten für den Wechsel zurück gemerkt. */
  icon: string;
  /** Dateiname des eigenen Bilds bei 'image'. */
  image: string | null;
}

/** Vorgabe: ohne Bild des ersten Songs erscheint dieses Symbol. */
export const DEFAULT_ICON = '🎶';

export const PLAYLIST_ICONS = ['🎶', '🚗', '🔥', '🏡', '🎉', '❤️', '😴', '🏃', '🎸', '🎧', '☀️', '🌙', '🎄', '🏖️', '🧘', '🍳'] as const;

export const isCoverKind = (v: unknown): v is CoverKind => v === 'first' || v === 'icon' || v === 'image';

// Ein Emoji als ein Zeichen auf dem Bildschirm: Flagge, Tastenkappe oder Bild mit Hautfarbe, ZWJ-Folgen (👨‍👩‍👧) und Tag-Flaggen.
const PART = '\\p{Extended_Pictographic}\\uFE0F?\\p{Emoji_Modifier}?';
let oneEmoji: RegExp | null = null;
try {
  oneEmoji = new RegExp(
    `^(?:\\p{Regional_Indicator}{2}|[#*0-9]\\uFE0F?\\u20E3|${PART}(?:\\u200D${PART})*[\\u{E0020}-\\u{E007E}]*\\u{E007F}?)$`,
    'u',
  );
} catch {
  // shortcut: ohne Unicode-Klassen nur grob (kurz, keine Buchstaben/Ziffern/Leerzeichen); genauer, falls je nötig.
}

/** Genau ein Emoji (auch zusammengesetzt)? Leerzeichen am Rand zählen nicht. */
export function isSingleEmoji(text: string): boolean {
  const t = text.trim();
  return oneEmoji ? oneEmoji.test(t) : t.length > 0 && [...t].length <= 10 && !/[\w\s]/.test(t);
}
