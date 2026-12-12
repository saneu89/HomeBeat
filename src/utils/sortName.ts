import { foldText } from '@/services/matching';

/** Alphabetische Sortierung der ganzen App: 0–Z = erst Zahlen (1, 2, 10), dann A bis Z; Z–0 genau umgekehrt. */
export type NameOrder = 'name' | 'nameDesc';

export const NAME_ORDERS: readonly { label: string; order: NameOrder }[] = [
  { label: '0–Z', order: 'name' },
  { label: 'Z–0', order: 'nameDesc' },
];

/** Buchstaben, die Unicode nicht in Grundbuchstabe + Akzent zerlegt. */
const LETTERS: Record<string, string> = { ø: 'o', æ: 'ae', œ: 'oe', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' };

/**
 * Schlüssel für einfachen Zeichenvergleich: Groß-/Kleinschreibung, Akzente und Sonderzeichen egal („(Radio) Bob“ = „radio bob“),
 * Zahlen mit Nullen aufgefüllt, damit 2 vor 10 steht. Namen ohne Buchstaben und Ziffern stehen hinter Z.
 * Statt Intl.Collator: der kennt „Sonderzeichen ignorieren“ auf Android nicht verlässlich und ist für Zehntausende Sender zu langsam.
 */
export function sortKey(name: string): string {
  return (
    foldText(name.normalize('NFKD'))
      .replace(/[øæœłđðþı]/g, (c) => LETTERS[c])
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .replace(/\d+/g, (d) => d.padStart(12, '0')) || '￿'
  );
}

/** Sortierte Kopie; weitere `names` entscheiden bei Gleichstand (z. B. Titel, dann Künstler). */
export function sortByName<T>(items: readonly T[], order: NameOrder, ...names: ((item: T) => string)[]): T[] {
  const keyed = items.map((item) => {
    const raw = names.map((name) => name(item));
    // \0 sortiert vor jedem Zeichen: „Abba“ vor „Abba Gold“, egal was danach kommt.
    return { item, key: [...raw.map(sortKey), ...raw].join('\0') };
  });
  keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  if (order === 'nameDesc') keyed.reverse();
  return keyed.map((k) => k.item);
}
