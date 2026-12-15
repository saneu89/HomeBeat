import type { UnifiedItem } from '@/types/UnifiedItem';

import { matchScore, normalizeText, primaryArtist, SAME_SONG_SCORE } from './matching';

/**
 * Rangfolge der Suchtreffer (Master-Prompt v8.6, Abschnitt 2 „Rangfolge der Treffer“).
 *
 * Erkennt zuerst die Absicht:
 * - Künstlersuche: Suchbegriff = Künstlername (und es gibt Songs dieses Künstlers, nicht nur
 *   Songs mit diesem Titel) → Künstler als Top-Treffer, seine Songs, seine Alben, der Rest.
 * - Songsuche (ggf. „Künstler + Titel“ in beliebiger Reihenfolge) → genau passender Song in der
 *   offiziellen Version, andere Versionen, ähnliche Titel und weitere Songs des Künstlers,
 *   Alben/Playlists, der Rest.
 * Jede Stufe hat eine Grundpunktzahl; innerhalb der Stufe entscheiden Boni (offiziell,
 * Künstler passt, bei mehreren Quellen gefunden), Abzüge (Live/Remix/Cover … wenn nicht gesucht)
 * und die Reihenfolge der Quelle (≈ Beliebtheit).
 *
 * Musikdateien auf dem Handy (Quelle `local`) ordnen sich ein, bestimmen aber nichts mit: Absicht, gesuchter
 * Künstler und Boni ergeben sich aus den anderen Quellen, solange die etwas Passendes haben.
 */

export interface RankedResults {
  /** Großer Top-Treffer (Künstler oder Song); nicht noch einmal in `items`. */
  topHit?: UnifiedItem;
  intent: 'artist' | 'song';
  items: UnifiedItem[];
  /** IDs der Songs, die es auch als Datei auf dem Handy gibt (`mergeDuplicates`) – abgespielt wird die Datei. */
  localIds?: ReadonlySet<string>;
}

export interface RankOptions {
  /**
   * ID des bereits angezeigten Top-Treffers: Ist er noch unter den Treffern, bleibt er oben –
   * später antwortende Quellen verdrängen ihn nicht.
   */
  pinnedTopId?: string;
}

/** Abwandlungen; im Zusatz des Titels (Klammern, nach „ - “) erkannt, Grundform → Schreibweisen. */
const VARIANTS: Record<string, RegExp> = {
  live: /\blive\b/,
  remix: /\b(remix|rmx|mix)\b/,
  cover: /\bcover\b/,
  acoustic: /\b(acoustic|akustik|unplugged)\b/,
  karaoke: /\bkaraoke\b/,
  instrumental: /\binstrumental\b/,
  sped: /\b(sped|speed)\s*up\b|\bspedup\b/,
  slowed: /\bslowed\b|\breverb\b/,
  nightcore: /\bnightcore\b/,
  piano: /\bpiano\b/,
  translated: /\b(deutsche|spanish|espanol|german|english|french|translated|traduccion|sub)\b/,
  '8d': /\b8d\b/,
};

/** Stufen; Abstand 100 > alle Boni/Abzüge zusammen, damit die Stufe immer Vorrang hat. */
const TIER = { top: 1000, first: 900, second: 800, third: 700, fourth: 600, rest: 500 } as const;
const BONUS_OFFICIAL = 20;
const BONUS_ARTIST = 15;
const BONUS_PER_EXTRA_SOURCE = 10;
const PENALTY_VARIANT = 40;
/** Abzug je Platz in der Liste der eigenen Quelle (Beliebtheit), gedeckelt. */
const PENALTY_PER_RANK = 0.5;
const MAX_RANK_PENALTY = 15;

const isLocal = (item: UnifiedItem) => item.source === 'local';
const tokens = (s: string) => new Set(s.split(' ').filter(Boolean));
const compact = (s: string) => s.replace(/\s+/g, '');
const subset = (a: Set<string>, b: Set<string>) => [...a].every((t) => b.has(t));

/** Einzelne Künstler eines Künstlerfelds („A, B & C feat. D“), normalisiert. */
function artistNames(artist: string): string[] {
  return artist
    .split(/,|;|\s+&\s+|\s+x\s+|\s+und\s+|\s+and\s+|\s+feat\.?\s+|\s+ft\.?\s+|\s+with\s+/i)
    .map((a) => normalizeText(a))
    .filter(Boolean);
}

function variantsIn(text: string): Set<string> {
  const t = normalizeText(text.replace(/[()[\]]/g, ' ')) + ' ' + text.toLowerCase();
  return new Set(Object.keys(VARIANTS).filter((k) => VARIANTS[k].test(t)));
}

/**
 * Kern des Titels ohne Zusätze: Klammern weg; bei „A - B“ fällt der Teil weg, der nur aus einem
 * Künstlernamen besteht (Video-Uploads „Künstler - Titel“), sonst bleibt der erste Teil.
 * `extra` = der abgetrennte Rest (dort werden Live/Remix … gesucht).
 */
function splitTitle(title: string, artists: string[]): { core: string; extra: string } {
  const brackets = title.match(/[([][^)\]]*[)\]]/g) ?? [];
  const parts = title.replace(/[([][^)\]]*[)\]]/g, ' ').split(/\s+[-–—|]\s+|\s+\/\/\s+/).map((p) => p.trim()).filter(Boolean);
  const isArtist = (p: string) => {
    const n = normalizeText(p);
    return !!n && artists.some((a) => a === n || subset(tokens(a), tokens(n)));
  };
  const kept = parts.length > 1 ? (parts.filter((p) => !isArtist(p))[0] ?? parts[0]) : (parts[0] ?? title);
  const extra = [...brackets, ...parts.filter((p) => p !== kept)].join(' ');
  return { core: normalizeText(kept), extra };
}

interface Facts {
  item: UnifiedItem;
  names: string[];
  core: string;
  variants: Set<string>;
  sourceRank: number;
  sources: number;
}

function analyse(items: UnifiedItem[], queryArtist: string | undefined): Facts[] {
  const perSource = new Map<string, number>();
  const facts = items.map((item) => {
    const rank = perSource.get(item.source) ?? 0;
    perSource.set(item.source, rank + 1);
    const names = item.type === 'artist' ? [normalizeText(item.title)] : artistNames(item.artist);
    const { core, extra } = splitTitle(item.title, queryArtist ? [...names, queryArtist] : names);
    // Die Reihenfolge der Dateien sagt nichts über Beliebtheit → voller Abzug.
    const sourceRank = isLocal(item) ? MAX_RANK_PENALTY / PENALTY_PER_RANK : rank;
    return { item, names, core, variants: variantsIn(extra), sourceRank, sources: 1 };
  });
  // Gleicher Song (Kern + erster Künstler) bei mehreren Quellen → Bonus.
  const bySong = new Map<string, Set<string>>();
  for (const f of facts) {
    if (f.item.type !== 'track' || isLocal(f.item)) continue;
    const key = `${f.core}|${f.names[0] ?? ''}`;
    bySong.set(key, (bySong.get(key) ?? new Set()).add(f.item.source));
  }
  for (const f of facts) {
    if (f.item.type === 'track' && !isLocal(f.item)) f.sources = bySong.get(`${f.core}|${f.names[0] ?? ''}`)?.size ?? 1;
  }
  return facts;
}

const byArtist = (f: Facts, artist: string) => f.names.some((n) => n === artist || compact(n) === compact(artist));

/**
 * Künstler im Suchbegriff finden: alle Wörter eines bekannten Künstlernamens kommen im Suchbegriff
 * vor (oder ohne Leerzeichen identisch, z. B. „annenmay kantereit“). Bevorzugt der längste Name;
 * nur Namen, zu denen es Songs gibt oder die als Künstler-Treffer vorkommen.
 */
function findQueryArtist(q: string, items: UnifiedItem[]): string | undefined {
  const qTokens = tokens(q);
  const counts = new Map<string, number>();
  for (const item of items) {
    if (item.type === 'artist') counts.set(normalizeText(item.title), counts.get(normalizeText(item.title)) ?? 0);
    if (item.type === 'track') for (const n of artistNames(item.artist)) counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  let best: string | undefined;
  let bestScore = -1;
  for (const [name, songs] of counts) {
    const matches = compact(name) === compact(q) || (name.length > 1 && subset(tokens(name), qTokens));
    if (!matches) continue;
    // Teiltreffer (Künstler + Titel) nur mit Songs dieses Künstlers, sonst greifen Zufallsnamen wie „lucky“.
    if (compact(name) !== compact(q) && songs === 0) continue;
    const score = tokens(name).size * 100 + songs;
    if (score > bestScore) {
      best = name;
      bestScore = score;
    }
  }
  return best;
}

function scoreOf(f: Facts, tier: number, wanted: Set<string>, artist: string | undefined): number {
  let score = tier;
  if (f.item.isOfficial) score += BONUS_OFFICIAL;
  if (artist && byArtist(f, artist)) score += BONUS_ARTIST;
  score += (f.sources - 1) * BONUS_PER_EXTRA_SOURCE;
  for (const v of f.variants) if (!wanted.has(v)) score -= PENALTY_VARIANT;
  score -= Math.min(MAX_RANK_PENALTY, f.sourceRank * PENALTY_PER_RANK);
  return score;
}

export function rankResults(query: string, items: UnifiedItem[], options: RankOptions = {}): RankedResults {
  const q = normalizeText(query);
  const wanted = variantsIn(query);
  // Suchbegriff ohne gewünschte Variantenwörter („the end doors live“ → „the end doors“).
  const qCore = normalizeText(
    query.replace(/[()[\]]/g, ' ').replace(new RegExp([...wanted].map((v) => VARIANTS[v].source).join('|') || '$^', 'gi'), ' '),
  );
  const qTokens = tokens(qCore);
  const online = items.filter((i) => !isLocal(i));
  let queryArtist = findQueryArtist(qCore, online);
  // Künstler nur von den eigenen Dateien bekannt: gilt, wenn keine andere Quelle einen Song dieses Namens hat.
  if (!queryArtist && !online.some((i) => i.type === 'track' && splitTitle(i.title, artistNames(i.artist)).core === qCore)) {
    queryArtist = findQueryArtist(qCore, items);
  }
  const fullArtist = !!queryArtist && compact(queryArtist) === compact(qCore);
  // Nur „Künstler + Titel“ zählt bei der Songsuche als gesuchter Künstler.
  const titleArtist = fullArtist ? undefined : queryArtist;
  const facts = analyse(items, titleArtist);

  const sameTitle = (f: Facts) => {
    if (f.item.type !== 'track' || !f.core) return false;
    const core = tokens(f.core);
    if (!subset(core, qTokens)) return false;
    // Was der Titel nicht abdeckt, muss der Künstler im Suchbegriff sein.
    const rest = new Set([...qTokens].filter((t) => !core.has(t)));
    return rest.size === 0 || (!!titleArtist && subset(rest, tokens(titleArtist)));
  };

  const artistSongs = fullArtist ? facts.filter((f) => f.item.type === 'track' && byArtist(f, queryArtist!)) : [];
  const titleHits = facts.filter((f) => !isLocal(f.item) && sameTitle(f) && f.core === qCore).length;
  // Eigene Dateien des Künstlers zählen nur, wenn kein anderer Song so heißt.
  const songsByArtist = titleHits === 0 ? artistSongs.length : artistSongs.filter((f) => !isLocal(f.item)).length;
  const intent: RankedResults['intent'] = fullArtist && songsByArtist >= Math.max(1, titleHits) ? 'artist' : 'song';

  const scored = new Map<UnifiedItem, number>();
  const tierOf = new Map<UnifiedItem, number>();
  if (intent === 'artist') {
    const artist = queryArtist!;
    // Nur ein Künstler wird Top-Treffer (der erste der Quelle); weitere Kanäle gleichen Namens stehen bei den Alben.
    const main = facts.find((f) => f.item.type === 'artist' && byArtist(f, artist));
    for (const f of facts) {
      const mine = byArtist(f, artist);
      let tier: number;
      if (f === main) tier = TIER.top;
      else if (f.item.type === 'track' && mine) tier = TIER.first; // seine Songs (Quellen-Reihenfolge ≈ beliebteste zuerst)
      else if ((f.item.type === 'album' || f.item.type === 'artist') && mine) tier = TIER.second; // seine Alben
      else tier = TIER.rest;
      tierOf.set(f.item, tier);
      scored.set(f.item, scoreOf(f, tier, wanted, artist));
    }
  } else {
    // Song mit passendem Titel, ohne ungewollte Abwandlung; der Künstler (gesucht oder vom besten Treffer) legt „offiziell“ fest.
    const plain = (f: Facts) => [...f.variants].every((v) => wanted.has(v)) && [...wanted].every((v) => f.variants.has(v));
    const candidates = facts.filter((f) => sameTitle(f) && plain(f) && (!titleArtist || byArtist(f, titleArtist)));
    const best = candidates.sort((a, b) => scoreOf(b, 0, wanted, titleArtist) - scoreOf(a, 0, wanted, titleArtist))[0];
    const songArtist = titleArtist ?? best?.names[0];
    for (const f of facts) {
      const mine = !!songArtist && byArtist(f, songArtist);
      let tier: number;
      if (f === best) tier = TIER.top;
      else if (sameTitle(f) && plain(f) && mine) tier = TIER.first; // derselbe Song, weitere Fassung des Künstlers
      else if (sameTitle(f)) tier = TIER.second; // andere Versionen (Live, Remix, Akustik, Cover)
      else if (f.item.type === 'track' && (mine || (!!f.core && overlap(f.core, qCore) >= 0.5))) tier = TIER.third;
      else if (f.item.type === 'artist' && mine) tier = TIER.third;
      else if (f.item.type === 'album' || f.item.type === 'playlist') tier = TIER.fourth;
      else tier = TIER.rest;
      // Abwandlungen sind in „andere Versionen“ gewollt – dort kein Abzug, sonst rutschen sie unter fremde Songs.
      const s = scoreOf(f, tier, tier === TIER.second ? new Set([...wanted, ...f.variants]) : wanted, songArtist);
      tierOf.set(f.item, tier);
      scored.set(f.item, s);
    }
  }

  const sorted = [...items].sort((a, b) => scored.get(b)! - scored.get(a)!);
  const pinned = options.pinnedTopId ? items.find((i) => i.id === options.pinnedTopId) : undefined;
  const topHit = pinned ?? sorted.find((i) => tierOf.get(i) === TIER.top);
  return { topHit, intent, items: topHit ? sorted.filter((i) => i !== topHit) : sorted };
}

/** Anteil der Suchwörter, die im Titel vorkommen. */
function overlap(core: string, q: string): number {
  const qt = tokens(q);
  if (qt.size === 0) return 0;
  const ct = tokens(core);
  return [...qt].filter((t) => ct.has(t)).length / qt.size;
}

/** Dauer-Toleranz, ab der zwei gleich benannte Songs als verschiedene Fassungen gelten. */
const SAME_SONG_MAX_DIFF_SEC = 5;

const feedKey = (url: string) => url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
/** Dieselbe Sendung in zwei Verzeichnissen: gleicher Feed oder gleicher Titel vom selben Anbieter. */
const samePodcast = (a: UnifiedItem, b: UnifiedItem) =>
  (!!a.feedUrl && !!b.feedUrl && feedKey(a.feedUrl) === feedKey(b.feedUrl)) ||
  (normalizeText(a.title) === normalizeText(b.title) && primaryArtist(a.artist) === primaryArtist(b.artist));

/**
 * Doppelte Songs verschiedener Quellen zusammenfassen (nach `rankResults`, damit der Bonus
 * „bei mehreren Quellen gefunden“ schon vergeben ist): gleicher Titel + gleicher erster Künstler
 * und – wenn beide bekannt – Dauer ±5 s. Die besser platzierte Fassung bleibt; die anderen findet
 * der StreamResolver beim Abspielen ohnehin über den Abgleich.
 * Dateien auf dem Handy gehen immer im Treffer der anderen Quelle auf (`localIds`) – mit demselben Maßstab,
 * nach dem der StreamResolver die Datei statt des Streams spielt (`findLocalFile`).
 */
export function mergeDuplicates(results: RankedResults): RankedResults {
  const all = results.topHit ? [results.topHit, ...results.items] : results.items;
  const files = all.filter(isLocal);
  const localIds = new Set<string>();
  /** Datei → bestplatzierter gleicher Song einer anderen Quelle. */
  const online = new Map<UnifiedItem, UnifiedItem>();
  for (const item of all) {
    if (isLocal(item) || item.type !== 'track') continue;
    for (const file of files) {
      if (matchScore(item, file) < SAME_SONG_SCORE) continue;
      localIds.add(item.id);
      if (!online.has(file)) online.set(file, item);
    }
  }
  const topHit = results.topHit && (online.get(results.topHit) ?? results.topHit);
  const ranked = { ...results, topHit, localIds, items: results.items.filter((i) => i !== topHit && !online.has(i)) };

  const kept = new Map<string, UnifiedItem[]>();
  const podcasts: UnifiedItem[] = [];
  const isDuplicate = (item: UnifiedItem) => {
    if (item.type === 'podcast') {
      const dup = podcasts.some((p) => p.source !== item.source && samePodcast(p, item));
      if (!dup) podcasts.push(item);
      return dup;
    }
    if (item.type !== 'track') return false;
    const key = `${normalizeText(item.title)}|${primaryArtist(item.artist)}`;
    const same = kept.get(key) ?? [];
    const dup = same.some(
      // Eine Datei, die oben nicht zugeordnet wurde, ist eine andere Aufnahme.
      (k) => k.source !== item.source && !isLocal(k) && !isLocal(item) && (!k.durationSec || !item.durationSec || Math.abs(k.durationSec - item.durationSec) <= SAME_SONG_MAX_DIFF_SEC),
    );
    if (!dup) kept.set(key, [...same, item]);
    return dup;
  };
  if (ranked.topHit) isDuplicate(ranked.topHit);
  return { ...ranked, items: ranked.items.filter((i) => !isDuplicate(i)) };
}
