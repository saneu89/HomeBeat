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

/** Ein Symbol besteht aus 1 bis 3 Emojis. */
export const MAX_ICONS = 3;

// Ein Emoji als ein Zeichen auf dem Bildschirm: Flagge, Tastenkappe oder Bild mit Hautfarbe, ZWJ-Folgen (👨‍👩‍👧) und Tag-Flaggen.
const PART = '\\p{Extended_Pictographic}\\uFE0F?\\p{Emoji_Modifier}?';
let emojiPattern: string | null = `\\p{Regional_Indicator}{2}|[#*0-9]\\uFE0F?\\u20E3|${PART}(?:\\u200D${PART})*[\\u{E0020}-\\u{E007E}]*\\u{E007F}?`;
try {
  new RegExp(emojiPattern, 'u');
} catch {
  // shortcut: ohne Unicode-Klassen nur grob (keine Buchstaben/Ziffern, zählt als ein Emoji); genauer, falls je nötig.
  emojiPattern = null;
}

/** Leerzeichen gehören nicht ins Symbol. */
export const cleanIcon = (text: string): string => text.replace(/\s+/g, '');

/** Die Emojis eines Symbols (zusammengesetzte zählen als eins) oder null, wenn es keine 1–3 Emojis sind. */
export function splitEmojis(text: string): string[] | null {
  const t = cleanIcon(text);
  if (!t) return null;
  if (!emojiPattern) return [...t].length <= 32 && !/\w/.test(t) ? [t] : null;
  const parts = t.match(new RegExp(emojiPattern, 'gu')) ?? [];
  return parts.length >= 1 && parts.length <= MAX_ICONS && parts.join('') === t ? parts : null;
}

export const isPlaylistIcon = (text: string): boolean => splitEmojis(text) !== null;

/**
 * Anordnung eines Symbols in einem quadratischen Feld der Breite `box`: Emojis je Zeile und Schriftgröße.
 * Eins wie bisher (`single`), zwei nebeneinander, drei als 2 + 1 – so passen sie auch in die kleinen Listen-Kacheln.
 */
export function iconLayout(icon: string, box: number, single: number): { parts: string[]; perRow: number; fontSize: number } {
  const parts = splitEmojis(icon) ?? [icon];
  if (parts.length === 1) return { parts, perRow: 1, fontSize: single };
  const rows = parts.length > 2 ? 2 : 1;
  const fontSize = Math.min(single, Math.floor(Math.min((box * 0.8) / (2 * 1.3), (box * 0.8) / (rows * 1.3))));
  return { parts, perRow: 2, fontSize };
}
