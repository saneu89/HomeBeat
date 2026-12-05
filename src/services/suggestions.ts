import type { UnifiedItem } from '@/types/UnifiedItem';

/**
 * Suchvorschläge (Master-Prompt v8.8), reine Funktionen: Wortanfang-Abgleich, Aufbau des
 * Vorschlagsfensters (bis 3 Künstler, 4 Songs, 2 Alben, Rest Text-Vorschläge, höchstens 10)
 * und Hervorhebung des eingegebenen Teils.
 */

export type Suggestion = { kind: 'item'; item: UnifiedItem } | { kind: 'text'; text: string };

export interface SuggestionInput {
  /** In Reihenfolge der Wichtigkeit: eigene Bibliothek, YouTube Music, Deezer. */
  items: UnifiedItem[];
  texts: string[];
}

const MAX_TOTAL = 10;
const MAX = { artist: 3, track: 4, album: 2 } as const;

/** Kleinbuchstaben, ohne Akzente; je Zeichen, damit Positionen für die Hervorhebung erhalten bleiben. */
const foldChar = (c: string) => c.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().charAt(0) || c.toLowerCase();
const fold = (s: string) => [...s].map(foldChar).join('');
const isWordChar = (c: string) => /[\p{L}\p{N}]/u.test(c);
const queryTokens = (q: string) => fold(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Anfangspositionen aller Wörter im (gefalteten) Text. */
function wordStarts(text: string): number[] {
  const starts: number[] = [];
  for (let i = 0; i < text.length; i++) if (isWordChar(text[i]) && (i === 0 || !isWordChar(text[i - 1]))) starts.push(i);
  return starts;
}

/**
 * Jedes Suchwort muss der Anfang eines eigenen Wortes im Namen sein („ed sh“ → „Ed Sheeran“,
 * „down“ → „System of a Down“). Liefert die Trefferbereiche [start, ende) oder null.
 */
export function prefixMatch(name: string, query: string): [number, number][] | null {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return null;
  const text = fold(name);
  const starts = wordStarts(text);
  const used = new Set<number>();
  const ranges: [number, number][] = [];
  // Längste Wörter zuerst, damit „s“ nicht das Wort von „system“ belegt.
  for (const t of [...tokens].sort((a, b) => b.length - a.length)) {
    const at = starts.find((s) => !used.has(s) && text.startsWith(t, s));
    if (at === undefined) return null;
    used.add(at);
    ranges.push([at, at + t.length]);
  }
  return ranges.sort((a, b) => a[0] - b[0]);
}

/** Text in Teile mit/ohne Hervorhebung zerlegen (für die Anzeige). */
export function highlight(text: string, query: string): { text: string; hit: boolean }[] {
  const ranges = prefixMatch(text, query) ?? [];
  const parts: { text: string; hit: boolean }[] = [];
  let pos = 0;
  for (const [a, b] of ranges) {
    if (a > pos) parts.push({ text: text.slice(pos, a), hit: false });
    parts.push({ text: text.slice(a, b), hit: true });
    pos = b;
  }
  if (pos < text.length) parts.push({ text: text.slice(pos), hit: false });
  return parts;
}

/** 3 = ganzer Name, 2 = Name beginnt mit der Eingabe, 1 = Wortanfänge irgendwo, 0 = passt nicht. */
function quality(name: string, query: string): number {
  const ranges = prefixMatch(name, query);
  if (!ranges) return 0;
  const n = queryTokens(name).join(' ');
  const q = queryTokens(query).join(' ');
  return n === q ? 3 : n.startsWith(q) ? 2 : 1;
}

const keyOf = (i: UnifiedItem) => (i.type === 'artist' ? fold(i.title) : `${fold(i.title)}|${fold(i.artist.split(/,|&| feat/i)[0].trim())}`);

export function buildSuggestions(query: string, input: SuggestionInput): Suggestion[] {
  const pick = (type: keyof typeof MAX) => {
    const seen = new Set<string>();
    return input.items
      .map((item, index) => {
        if (item.type !== type) return null;
        // Songs passen über Titel oder Künstler („sys“ → „Toxicity – System of a Down“).
        const q = Math.max(quality(item.title, query), type === 'artist' ? 0 : quality(item.artist, query));
        return q > 0 ? { item, q, index } : null;
      })
      .filter((x): x is { item: UnifiedItem; q: number; index: number } => !!x)
      .sort((a, b) => b.q - a.q || a.index - b.index)
      .filter(({ item }) => !seen.has(keyOf(item)) && !!seen.add(keyOf(item)))
      .slice(0, MAX[type])
      .map(({ item }) => item);
  };
  const entities = [...pick('artist'), ...pick('track'), ...pick('album')];
  const names = new Set(entities.map((i) => fold(i.title)));
  const q = fold(query.trim());
  const texts = [...new Set(input.texts.map((t) => t.trim()).filter(Boolean))]
    .filter((t) => fold(t) !== q && !names.has(fold(t)))
    .slice(0, Math.max(1, MAX_TOTAL - entities.length));
  return [...entities.map((item) => ({ kind: 'item' as const, item })), ...texts.map((text) => ({ kind: 'text' as const, text }))].slice(0, MAX_TOTAL);
}
