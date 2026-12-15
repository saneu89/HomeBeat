import type { UnifiedItem } from '@/types/UnifiedItem';

import { foldText, normalizeText } from './matching';

/** Reine Logik der Startseite und der Empfehlungen (ohne Netz und Datenbank, Test: scripts/check-home.mts). */

/** Abschnitte in Standard-Reihenfolge (Plan v9.0, B2). */
export const HOME_SECTIONS = [
  { id: 'recent', title: 'Kürzlich gehört' },
  { id: 'artistReleases', title: 'Neues deiner Lieblingskünstler' },
  { id: 'newReleases', title: 'Neuerscheinungen für dich' },
  { id: 'upcoming', title: 'In Kürze verfügbar' },
  { id: 'recommended', title: 'Für dich empfohlen' },
  { id: 'rediscover', title: 'Wiederentdecken' },
  { id: 'stations', title: 'Deine Lieblingssender' },
  { id: 'continue', title: 'Weiterhören' },
] as const;
export type HomeSectionId = (typeof HOME_SECTIONS)[number]['id'];
export const sectionTitle = (id: HomeSectionId) => HOME_SECTIONS.find((s) => s.id === id)!.title;

/** Einstellung „Startseite anpassen“ (settings-Schlüssel `home`, auch in der Sicherung). */
export interface HomeLayout {
  order: HomeSectionId[];
  hidden: HomeSectionId[];
}

/** Unbekanntes fällt weg, später dazugekommene Abschnitte stehen am Ende. */
export function parseLayout(json: string | null): HomeLayout {
  const all = HOME_SECTIONS.map((s) => s.id);
  let saved: { order?: unknown; hidden?: unknown } = {};
  try {
    saved = JSON.parse(json ?? '{}') ?? {};
  } catch {
    // unlesbar → Standard
  }
  const known = (v: unknown) => (Array.isArray(v) ? [...new Set(all.filter((id) => v.includes(id)))] : []);
  const order = Array.isArray(saved.order) ? [...new Set(saved.order as HomeSectionId[])].filter((id) => all.includes(id)) : [];
  return { order: [...order, ...all.filter((id) => !order.includes(id))], hidden: known(saved.hidden) };
}

export function greeting(hour: number): string {
  if (hour < 5) return 'Gute Nacht';
  if (hour < 11) return 'Guten Morgen';
  if (hour < 18) return 'Guten Tag';
  return 'Guten Abend';
}

// ─── Geschmack ───────────────────────────────────────

export interface ArtistTaste {
  name: string;
  weight: number;
}

/** Nur der erste Künstler („Ed Sheeran, Beyoncé“ → „Ed Sheeran“); „Simon & Garfunkel“ bleibt zusammen. */
export const leadArtist = (artist: string) => artist.split(/,|;|\s+(?:feat|ft)\.?\s+/i)[0].trim();

const FAVORITE_WEIGHT = 3;
/** Ab hier gilt ein Künstler als gern gehört (drei Wiedergaben oder ein Favorit). */
const MIN_WEIGHT = 3;

/** Gern gehörte Künstler aus Verlauf (je Wiedergabe 1), Favoriten (je 3) und Playlists (je 1), stärkste zuerst. */
export function artistTaste(played: { item: UnifiedItem; plays: number }[], favorites: UnifiedItem[], playlistSongs: UnifiedItem[]): ArtistTaste[] {
  const artists = new Map<string, ArtistTaste>();
  const add = (item: UnifiedItem, weight: number) => {
    const name = leadArtist(item.artist);
    if (item.type !== 'track' || !name) return;
    const entry = artists.get(foldText(name)) ?? { name, weight: 0 };
    entry.weight += weight;
    artists.set(foldText(name), entry);
  };
  played.forEach((p) => add(p.item, p.plays));
  favorites.forEach((f) => add(f, FAVORITE_WEIGHT));
  playlistSongs.forEach((s) => add(s, 1));
  return [...artists.values()].filter((a) => a.weight >= MIN_WEIGHT).sort((a, b) => b.weight - a.weight);
}

// ─── Neuerscheinungen ────────────────────────────────

export interface Release {
  item: UnifiedItem;
  /** Erscheinungstag, JJJJ-MM-TT. */
  date: string;
  kind: 'Album' | 'Single' | 'EP';
  followed: boolean;
  /** „Weil du X hörst“. */
  because: string;
  weight: number;
}

/** Kalendertag auf diesem Gerät, um `days` verschoben. */
export function isoDay(now: Date, days = 0): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

const FOLLOWED_DAYS = 56;
const FOR_YOU_DAYS = 28;
/** Was der Zwischenspeicher behalten muss. */
export const isRelevant = (date: string, now: Date) => date >= isoDay(now, -FOLLOWED_DAYS);

/** Ohne Zusätze in Klammern: „Play (Deluxe)“ ist dieselbe Veröffentlichung wie „Play“. */
export const releaseKey = (r: Release) =>
  `${foldText(r.item.artist)}|${normalizeText(r.item.title.replace(/\s*[([].*$/, '')) || foldText(r.item.title)}`;

/** Ausgaben derselben Veröffentlichung zusammenfassen; es bleibt der kürzeste Titel, bei Gleichstand der erste. */
export function mergeEditions(releases: Release[], withKind = true): Release[] {
  const best = new Map<string, Release>();
  for (const r of releases) {
    const key = releaseKey(r) + (withKind ? `|${r.kind}` : '');
    const old = best.get(key);
    const [keep, other] = !old || r.item.title.length < old.item.title.length ? [r, old] : [old, r];
    // Für Angekündigtes hat oft nur eine der Quellen ein Cover.
    best.set(key, keep.item.artworkUrl || !other?.item.artworkUrl ? keep : { ...keep, item: { ...keep.item, artworkUrl: other.item.artworkUrl } });
  }
  return [...best.values()];
}

const newestFirst = (a: Release, b: Release) => b.date.localeCompare(a.date);

export function releasesFor(section: 'artistReleases' | 'newReleases' | 'upcoming', releases: Release[], now: Date): Release[] {
  const today = isoDay(now);
  const out = (days: number) => (r: Release) => r.date <= today && r.date >= isoDay(now, -days);
  switch (section) {
    case 'artistReleases':
      return mergeEditions(releases.filter((r) => r.followed && out(FOLLOWED_DAYS)(r))).sort(newestFirst);
    case 'newReleases':
      return mergeEditions(releases.filter((r) => !r.followed && out(FOR_YOU_DAYS)(r))).sort((a, b) => b.weight - a.weight || newestFirst(a, b));
    case 'upcoming':
      // Deezer und MusicBrainz nennen dieselbe Veröffentlichung oft mit verschiedener Art.
      return mergeEditions(releases.filter((r) => r.date > today), false).sort((a, b) => a.date.localeCompare(b.date));
  }
}

const MONTHS = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];

/** „12. Feb.“ */
export function shortDate(date: string): string {
  const [, month, day] = date.split('-').map(Number);
  return `${day}. ${MONTHS[month - 1]}`;
}

/** „morgen“, „in 5 Tagen“ */
export function countdown(date: string, now: Date): string {
  const [y, m, d] = date.split('-').map(Number);
  const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
  return days <= 0 ? 'heute' : days === 1 ? 'morgen' : `in ${days} Tagen`;
}
