import type { UnifiedItem } from '@/types/UnifiedItem';

/**
 * Normalisierung und Ähnlichkeit für „gleicher Song?“ – genutzt vom StreamResolver
 * (Songs ohne eigenen Stream) und später vom AggregatorService (Doppelte zusammenfassen).
 */

const NOISE = /\b(official|offizielles?|music|musik|video|audio|lyrics?|lyric video|hd|hq|4k|visualizer|remaster(ed)?(\s+\d{4})?|\d{4}\s+remaster(ed)?|explicit|clean|version)\b/g;

/** Für jeden Textvergleich: Groß-/Kleinschreibung, Akzente und doppelte Leerzeichen egal („  MÜNCHEN “ = „munchen“). */
export function foldText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Für Abfragen an Quellen: klein, ohne doppelte Leerzeichen. Akzente bleiben, weil YouTube „schön“ und
 * „schon“ unterscheidet; „beyonce“ findet dort trotzdem „Beyoncé“.
 */
export function normalizeQuery(s: string): string {
  return s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Merkt sich Ergebnisse: Beim Abgleich mit Tausenden Dateien auf dem Handy kommen dieselben Texte immer wieder,
 * und die Textzerlegung kostet dabei fast die ganze Zeit.
 */
function remembered<T>(fn: (s: string) => T): (s: string) => T {
  const known = new Map<string, T>();
  return (s) => {
    let value = known.get(s);
    if (value === undefined) {
      if (known.size > 30_000) known.clear();
      known.set(s, (value = fn(s)));
    }
    return value;
  };
}

export const normalizeText = remembered((s) =>
  foldText(s)
    .replace(/[\(\[][^\)\]]*(official|video|audio|lyric|remaster|visualizer|hd|4k)[^\)\]]*[\)\]]/g, ' ')
    .replace(/\b(feat|ft|featuring)\.?\s+[^-()[\]]+/g, ' ')
    .replace(NOISE, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim(),
);

/** Trennt mehrere Künstler („A feat. B“, „A & B“, „A, B“). */
export const ARTIST_SEPARATORS = /,|;|\s+x\s+|\s+&\s+|\s+und\s+|\s+and\s+|\s+feat\.?\s+|\s+ft\.?\s+/i;

/** Erster Künstler, ohne „feat.“ usw. */
export const primaryArtist = remembered((artist) => normalizeText(artist.split(ARTIST_SEPARATORS)[0] ?? artist));

function tokens(s: string): Set<string> {
  return new Set(s.split(' ').filter((t) => t.length > 0));
}

/** Jaccard-Ähnlichkeit der Wörter, 0..1 */
export function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ta = tokens(a);
  const tb = tokens(b);
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  const union = ta.size + tb.size - inter;
  return union === 0 ? 0 : inter / union;
}

export interface MatchTarget {
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
  isrc?: string;
}

/** Abwandlungen eines Songs – nur erlaubt, wenn der gesuchte Titel das Wort selbst enthält. */
const VARIANT_WORDS = ['slowed', 'reverb', 'sped', 'nightcore', 'remix', 'cover', 'karaoke', 'instrumental', 'live', 'edit', '8d'];

/** Variantenwörter im Rohtext (vor normalizeText, das z. B. Klammern mit „version“ entfernt). */
const variantWords = remembered((s): ReadonlySet<string> => {
  const words = new Set(s.toLowerCase().split(/[^a-z0-9]+/));
  return new Set(VARIANT_WORDS.filter((w) => words.has(w)));
});

/**
 * Bewertet, wie gut `candidate` zum gesuchten Song passt (0..1, < 0 = ausgeschlossen).
 * Streng (lieber „nicht gefunden“ als ein falscher Song):
 * - Dauer muss auf ±5 s passen. Kennt der gesuchte Song keine (Spotify-Export), zählt nur eine offizielle
 *   Aufnahme oder ein Treffer vom selben Album, bei fast gleichem Titel.
 * - Künstler muss passen (im Künstlerfeld, nicht nur irgendwo im Titel).
 * - Varianten (slowed, remix, live …) nur, wenn der gesuchte Titel das Wort selbst enthält.
 */
export function matchScore(target: MatchTarget, candidate: UnifiedItem): number {
  if (candidate.type !== 'track') return -1;
  if (target.durationSec && (!candidate.durationSec || Math.abs(target.durationSec - candidate.durationSec) > 5)) return -1;
  if (target.isrc && candidate.isrc) return target.isrc === candidate.isrc ? 1 : -1;

  const wanted = variantWords(target.title);
  for (const w of variantWords(candidate.title)) if (!wanted.has(w)) return -1;

  const tArtist = primaryArtist(target.artist);
  const cArtist = normalizeText(candidate.artist);
  if (!tArtist || !cArtist) return -1;
  const artistOk = ` ${cArtist} `.includes(` ${tArtist} `) || similarity(tArtist, primaryArtist(candidate.artist)) >= 0.8;
  if (!artistOk) return -1;

  const tTitle = normalizeText(target.title);
  const cTitle = normalizeText(candidate.title);
  // Bei Videos steht der Künstler oft zusätzlich im Titel („Künstler - Titel“).
  const titleSim = Math.max(similarity(tTitle, cTitle), similarity(tTitle, cTitle.replace(tArtist, '').trim()));
  const sameAlbum = !!target.album && !!candidate.album && similarity(normalizeText(target.album), normalizeText(candidate.album)) >= 0.6;
  if (titleSim < (target.durationSec ? 0.7 : 0.8)) return -1;
  if (!target.durationSec && !candidate.isOfficial && !sameAlbum) return -1;

  let score = 0.6 + titleSim * 0.3;
  if (candidate.isOfficial) score += 0.05;
  if (sameAlbum) score += 0.05;
  return score;
}

/** Ab diesem Wert ist eine Datei auf dem Handy dieselbe Aufnahme und spielt statt des Streams – darunter liefe ein nur ähnlicher Song. */
export const SAME_SONG_SCORE = 0.87;

/** Bester Treffer mit Mindestwert, sonst undefined. */
export function bestMatch(target: MatchTarget, candidates: UnifiedItem[], minScore = 0.6): UnifiedItem | undefined {
  let best: UnifiedItem | undefined;
  let bestScore = minScore;
  for (const c of candidates) {
    const s = matchScore(target, c);
    if (s >= bestScore) {
      best = c;
      bestScore = s;
    }
  }
  return best;
}
