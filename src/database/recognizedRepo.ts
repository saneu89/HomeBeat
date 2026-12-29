import type { RecognizedSong } from '@/providers/shazam/query';
import { foldText } from '@/services/matching';

import { getDb } from './db';
import { getSetting, setSetting } from './settingsRepo';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Die Bibliothek zeigt nur, was in den letzten 24 Stunden erkannt wurde (v9.3, Block 3). */
export const RECENT_MS = DAY_MS;

/** Aufbewahrung in Tagen, 0 = nie löschen. Eintrag in `SETTINGS` der Sicherung. */
export const KEEP_KEY = 'recognizedKeep';
export const KEEP_CHOICES = [7, 30, 90, 0] as const;
export type KeepDays = (typeof KEEP_CHOICES)[number];
export const DEFAULT_KEEP_DAYS: KeepDays = 30;

export function parseKeepDays(raw: string | null | undefined): KeepDays {
  const n = raw == null ? NaN : Number(raw);
  return (KEEP_CHOICES as readonly number[]).includes(n) ? (n as KeepDays) : DEFAULT_KEEP_DAYS;
}

export const getKeepDays = async () => parseKeepDays(await getSetting(KEEP_KEY));
export const setKeepDays = (days: KeepDays) => setSetting(KEEP_KEY, String(days));

/** Wann ein Eintrag gelöscht wird; Infinity bei „Nie“. */
export const expiresAt = (recognizedAt: number, days: KeepDays) => (days ? recognizedAt + days * DAY_MS : Infinity);

/** Abgelaufenes löschen (beim App-Start). Ergebnis: Anzahl gelöschter Einträge. */
export async function purgeRecognized(now = Date.now()): Promise<number> {
  const days = await getKeepDays();
  if (!days) return 0;
  const db = await getDb();
  return (await db.runAsync('DELETE FROM recognized WHERE recognized_at < ?', now - days * DAY_MS)).changes;
}

/** Liste „Erkannt“ (Plan v9.2, S1): Songs aus der Songerkennung mit Datum, neueste oben. */
export interface RecognizedEntry extends RecognizedSong {
  songKey: string;
  recognizedAt: number;
}

interface Row {
  song_key: string;
  title: string;
  artist: string;
  album: string | null;
  artwork_url: string | null;
  isrc: string | null;
  shazam_key: string | null;
  recognized_at: number;
}

export const recognizedKey = (song: Pick<RecognizedSong, 'artist' | 'title'>) => `${foldText(song.artist)}|${foldText(song.title)}`;

const toEntry = (r: Row): RecognizedEntry => ({
  songKey: r.song_key,
  title: r.title,
  artist: r.artist,
  album: r.album ?? undefined,
  artworkUrl: r.artwork_url ?? undefined,
  isrc: r.isrc ?? undefined,
  key: r.shazam_key ?? undefined,
  recognizedAt: r.recognized_at,
});

/** `replace: false` (Wiederherstellen): Vorhandenes bleibt, wie es ist. Ergebnis: ob sich etwas geändert hat. */
export async function addRecognized(song: RecognizedSong, at = Date.now(), replace = true): Promise<boolean> {
  const db = await getDb();
  const result = await db.runAsync(
    `INSERT INTO recognized (song_key, title, artist, album, artwork_url, isrc, shazam_key, recognized_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (song_key) DO ${replace ? 'UPDATE SET recognized_at = excluded.recognized_at' : 'NOTHING'}`,
    recognizedKey(song),
    song.title,
    song.artist,
    song.album ?? null,
    song.artworkUrl ?? null,
    song.isrc ?? null,
    song.key ?? null,
    at,
  );
  return result.changes > 0;
}

/** `since`: nur ab diesem Zeitpunkt (Bibliothek: letzte 24 Stunden). */
export async function listRecognized(limit = 500, since = 0): Promise<RecognizedEntry[]> {
  const db = await getDb();
  return (await db.getAllAsync<Row>('SELECT * FROM recognized WHERE recognized_at >= ? ORDER BY recognized_at DESC LIMIT ?', since, limit)).map(toEntry);
}

export async function deleteRecognized(songKey: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM recognized WHERE song_key = ?', songKey);
}

export async function clearRecognized(): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM recognized');
}
