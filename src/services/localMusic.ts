import { useSyncExternalStore } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';

import { makeItemId, type UnifiedItem } from '@/types/UnifiedItem';

import LocalMusic, { type LocalFile } from '../../modules/local-music/index';
import { bestMatch, foldText } from './matching';

/**
 * Eigene Musikdateien („Auf diesem Handy“). Android führt sie samt Tags selbst in einer Datenbank, deshalb gibt es
 * hier keine zweite: Die Liste liegt im Speicher und wird beim App-Start und per Knopf neu gelesen.
 */

export interface LocalTrack extends UnifiedItem {
  uri: string;
  folder: string;
  fileName: string;
  trackNo: number;
}

/** Kürzeres sind meist Sprachnachrichten und Töne. */
const MIN_DURATION_MS = 30_000;
/** Vorrang vor dem Stream nur bei (fast) gleichem Titel – sonst liefe statt des gewünschten Songs ein ähnlicher. */
const SAME_SONG_SCORE = 0.87;

export const localMusicAvailable = LocalMusic !== null;

const PERMISSION =
  Platform.OS === 'android' && Number(Platform.Version) < 33
    ? PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE
    : PermissionsAndroid.PERMISSIONS.READ_MEDIA_AUDIO;

/** null = noch nie gelesen oder keine Berechtigung. */
let tracks: LocalTrack[] | null = null;
let scan: Promise<LocalTrack[] | null> = Promise.resolve(null);
const listeners = new Set<() => void>();

function toTrack(f: LocalFile): LocalTrack {
  return {
    // Ordner + Dateiname statt Androids laufender Nummer: bleibt nach neuem Einlesen und auf einem neuen Handy gleich.
    id: makeItemId('local', f.folder + f.fileName),
    type: 'track',
    source: 'local',
    title: f.title || f.fileName,
    artist: f.artist ?? '',
    album: f.album ?? undefined,
    durationSec: f.durationMs ? Math.round(f.durationMs / 1000) : undefined,
    artworkUrl: f.artworkUrl,
    isLive: false,
    isExplicit: false,
    uri: f.uri,
    folder: f.folder,
    fileName: f.fileName,
    trackNo: f.trackNo,
  };
}

async function read(): Promise<LocalTrack[] | null> {
  if (!LocalMusic || !(await PermissionsAndroid.check(PERMISSION))) return null;
  const files = await LocalMusic.getMusic();
  return files.filter((f) => !f.durationMs || f.durationMs >= MIN_DURATION_MS).map(toTrack);
}

/** Liest die Dateien neu ein, ohne nach der Berechtigung zu fragen. Wirft nicht; liefert die Fehlermeldung. */
export async function scanLocalMusic(): Promise<string | null> {
  const run = read();
  // Scheitert das Lesen, gilt weiter der letzte Stand.
  scan = run.catch(() => tracks);
  tracks = await scan;
  listeners.forEach((l) => l());
  return run.then(
    () => null,
    (e: unknown) => (e instanceof Error ? e.message : String(e)),
  );
}

/** Fragt nach der Berechtigung und liest ein. `blocked` = Android fragt nicht mehr, nur noch über die Einstellungen. */
export async function requestLocalMusic(): Promise<'granted' | 'denied' | 'blocked'> {
  const result = await PermissionsAndroid.request(PERMISSION);
  if (result !== 'granted') return result === 'never_ask_again' ? 'blocked' : 'denied';
  await scanLocalMusic();
  return 'granted';
}

/** Alle Musikdateien; null = keine Berechtigung oder noch nicht gelesen. */
export const useLocalMusic = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => tracks,
  );

/**
 * Die Datei zu einem Song: er selbst oder dieselbe Aufnahme (dann spielt sie statt des Streams).
 * shortcut: vergleicht mit allen Dateien; die Dauer sortiert fast alle sofort aus. Ab Zehntausenden einen Index nach Künstler anlegen.
 */
export async function findLocalFile(item: UnifiedItem): Promise<LocalTrack | undefined> {
  if (item.type !== 'track') return undefined;
  const list = (await scan) ?? [];
  return list.find((t) => t.id === item.id) ?? (bestMatch(item, list, SAME_SONG_SCORE) as LocalTrack | undefined);
}

/** Dateien, in deren Titel, Künstler oder Album jedes Suchwort vorkommt. */
export async function searchLocalMusic(query: string, limit = 40): Promise<LocalTrack[]> {
  const words = foldText(query).split(' ');
  const hits: LocalTrack[] = [];
  for (const t of (await scan) ?? []) {
    const text = foldText(`${t.title} ${t.artist} ${t.album ?? ''}`);
    if (words.every((w) => text.includes(w)) && hits.push(t) === limit) break;
  }
  return hits;
}
