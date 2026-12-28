import type { RecognizedSong } from '@/providers/shazam/query';
import { foldText } from '@/services/matching';

import { getDb } from './db';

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

export async function listRecognized(limit = 500): Promise<RecognizedEntry[]> {
  const db = await getDb();
  return (await db.getAllAsync<Row>('SELECT * FROM recognized ORDER BY recognized_at DESC LIMIT ?', limit)).map(toEntry);
}

export async function deleteRecognized(songKey: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM recognized WHERE song_key = ?', songKey);
}

export async function clearRecognized(): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM recognized');
}
