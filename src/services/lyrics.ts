import type { UnifiedItem } from '@/types/UnifiedItem';

import { matchScore, normalizeText, primaryArtist } from './matching';

/** Reine Logik der Liedtexte (ohne Netz und Datenbank, Test: scripts/check-lyrics.mts). */

export interface LyricLine {
  timeSec: number;
  text: string;
}

export interface Lyrics {
  /** Zeilen mit Zeitmarken; leer = nur `plain`. */
  lines: LyricLine[];
  plain: string;
}

/** Antwort von LRCLIB (https://lrclib.net/docs). */
export interface LrclibEntry {
  trackName: string;
  artistName: string;
  albumName?: string | null;
  duration?: number | null;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

/** LRC: „[01:03.84] Text“, auch mehrere Zeitmarken je Zeile; Zeitmarken einzelner Wörter (<…>) fallen weg. */
export function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const marks = /^((?:\s*\[\d+:\d{1,2}(?:[.:]\d+)?\])+)(.*)$/.exec(raw);
    if (!marks) continue;
    const text = marks[2].replace(/<\d+:\d{1,2}(?:[.:]\d+)?>/g, '').replace(/\s+/g, ' ').trim();
    for (const [, min, sec, frac] of marks[1].matchAll(/\[(\d+):(\d{1,2})(?:[.:](\d+))?\]/g)) {
      lines.push({ timeSec: Number(min) * 60 + Number(sec) + Number(`0.${frac ?? 0}`), text });
    }
  }
  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

/** Zeile an dieser Stelle; -1 vor der ersten. */
export function activeLine(lines: LyricLine[], positionSec: number): number {
  let active = -1;
  for (const [i, line] of lines.entries()) {
    if (line.timeSec > positionSec) break;
    active = i;
  }
  return active;
}

export const lyricsKey = (item: Pick<UnifiedItem, 'artist' | 'title' | 'durationSec'>) =>
  [primaryArtist(item.artist), normalizeText(item.title), Math.round(item.durationSec ?? 0)].join('|');

/** Zeitmarken passen nur zur selben Aufnahme. */
const SYNC_TOLERANCE_SEC = 3;

/** Bester Eintrag zum Song: erst zeitgesteuerter Text derselben Länge, dann einfacher Text. */
export function pickLyrics(item: UnifiedItem, entries: LrclibEntry[]): { synced: string | null; plain: string | null; instrumental: boolean } | null {
  const fits = entries.filter((e) => {
    const candidate: UnifiedItem = {
      ...item,
      id: 'import:lrclib',
      type: 'track',
      title: e.trackName,
      artist: e.artistName,
      album: e.albumName ?? undefined,
      durationSec: undefined,
      isrc: undefined,
      isOfficial: true,
    };
    return matchScore({ title: item.title, artist: item.artist, album: item.album }, candidate) > 0;
  });
  const sameLength = (e: LrclibEntry) => !!item.durationSec && !!e.duration && Math.abs(e.duration - item.durationSec) <= SYNC_TOLERANCE_SEC;
  const timed = fits.find((e) => e.syncedLyrics && sameLength(e));
  const hit = timed ?? fits.find((e) => e.plainLyrics) ?? fits.find((e) => e.instrumental && sameLength(e));
  if (!hit) return null;
  return { synced: timed?.syncedLyrics ?? null, plain: hit.plainLyrics ?? null, instrumental: !!hit.instrumental };
}
