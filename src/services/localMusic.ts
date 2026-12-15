import { File } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';

import { getSetting, setSetting } from '@/database/settingsRepo';
import { makeItemId, type UnifiedItem } from '@/types/UnifiedItem';

import LocalMusic, { type LocalFile } from '../../modules/local-music/index';
import { bestMatch, foldText, SAME_SONG_SCORE } from './matching';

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

/** Einstellungen → Lokale Musik (settings-Schlüssel `localMusic`, auch in der Sicherung). */
export interface LocalSettings {
  enabled: boolean;
  /** Kürzeres sind meist Sprachnachrichten und Töne. */
  minSec: number;
  /** Ordner, deren Dateien nicht erscheinen (genau so, wie Android sie nennt). */
  excluded: string[];
}

const KEY = 'localMusic';
let settings: LocalSettings = { enabled: true, minSec: 30, excluded: [] };

async function loadSettings(): Promise<void> {
  try {
    const saved = JSON.parse((await getSetting(KEY)) ?? '{}') as Partial<LocalSettings>;
    settings = { ...settings, ...saved };
    if (!Array.isArray(settings.excluded)) settings.excluded = [];
  } catch {
    // Unlesbar: bisheriger Stand gilt.
  }
}

export const localMusicAvailable = LocalMusic !== null;

const PERMISSION =
  Platform.OS === 'android' && Number(Platform.Version) < 33
    ? PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE
    : PermissionsAndroid.PERMISSIONS.READ_MEDIA_AUDIO;

/** null = noch nie gelesen oder keine Berechtigung. */
let tracks: LocalTrack[] | null = null;
/** Wie `useLocalMusic` außerhalb der Oberfläche; liest die Dateien, falls noch nicht geschehen. */
export async function getLocalMusic(): Promise<LocalTrack[]> {
  if (!all) await scanLocalMusic();
  return (await scan) ?? [];
}

/** Alle gelesenen Dateien, auch zu kurze und ausgeschlossene. */
let all: LocalTrack[] | null = null;
let scan: Promise<LocalTrack[] | null> = Promise.resolve(null);
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const emit = () => listeners.forEach((l) => l());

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

function visible(): LocalTrack[] | null {
  const excluded = new Set(settings.excluded);
  return all && all.filter((t) => (!t.durationSec || t.durationSec >= settings.minSec) && !excluded.has(t.folder));
}

async function read(): Promise<LocalTrack[] | null> {
  await loadSettings();
  if (!LocalMusic || !settings.enabled || !(await PermissionsAndroid.check(PERMISSION))) all = null;
  else all = (await LocalMusic.getMusic()).map(toTrack);
  return visible();
}

/** Liest die Dateien neu ein, ohne nach der Berechtigung zu fragen. Wirft nicht; liefert die Fehlermeldung. */
export async function scanLocalMusic(): Promise<string | null> {
  const run = read();
  // Scheitert das Lesen, gilt weiter der letzte Stand.
  scan = run.catch(() => tracks);
  tracks = await scan;
  emit();
  return run.then(
    () => null,
    (e: unknown) => (e instanceof Error ? e.message : String(e)),
  );
}

/** Ändert die Einstellungen; wirkt sofort auf Listen, Suche und Wiedergabe. */
export async function setLocalSettings(patch: Partial<LocalSettings>): Promise<void> {
  settings = { ...settings, ...patch };
  const saved = setSetting(KEY, JSON.stringify(settings));
  if (patch.enabled !== undefined) {
    await saved;
    await scanLocalMusic();
    return;
  }
  tracks = visible();
  scan = Promise.resolve(tracks);
  emit();
  await saved;
}

export const useLocalSettings = () => useSyncExternalStore(subscribe, () => settings);

/** Fragt nach der Berechtigung, schaltet lokale Musik ein und liest sie. `blocked` = Android fragt nicht mehr, nur noch über die Einstellungen. */
export async function requestLocalMusic(): Promise<'granted' | 'denied' | 'blocked'> {
  const result = await PermissionsAndroid.request(PERMISSION);
  if (result !== 'granted') return result === 'never_ask_again' ? 'blocked' : 'denied';
  await setLocalSettings({ enabled: true });
  return 'granted';
}

/** Alle Musikdateien; null = keine Berechtigung oder noch nicht gelesen. */
export const useLocalMusic = () =>
  useSyncExternalStore(subscribe, () => tracks);

/** Wie `useLocalMusic`, aber samt zu kurzen und ausgeschlossenen Dateien (für die Ordnerauswahl). */
export const useAllLocalFiles = () => useSyncExternalStore(subscribe, () => all);

/**
 * Die Datei zu einem Song: er selbst oder dieselbe Aufnahme (dann spielt sie statt des Streams).
 * shortcut: vergleicht mit allen Dateien; die Dauer sortiert fast alle sofort aus. Ab Zehntausenden einen Index nach Künstler anlegen.
 */
export async function findLocalFile(item: UnifiedItem): Promise<LocalTrack | undefined> {
  if (item.type !== 'track') return undefined;
  const list = (await scan) ?? [];
  // Steht die Datei selbst in einer Playlist, spielt sie auch aus einem ausgeschlossenen Ordner.
  return (
    all?.find((t) => t.id === item.id) ??
    // Gibt es den Song mehrfach, die FLAC-Fassung.
    ((bestMatch(item, list.filter((t) => /\.flac$/i.test(t.fileName)), SAME_SONG_SCORE) ?? bestMatch(item, list, SAME_SONG_SCORE)) as LocalTrack | undefined)
  );
}

/** Format laut Dateiendung, mittlere Bitrate aus Dateigröße und Dauer. */
export function localFormat(track: LocalTrack): { codec?: string; bitrateKbps?: number } {
  const ext = /\.(\w{2,4})$/.exec(track.fileName)?.[1].toLowerCase();
  let bytes = 0;
  try {
    bytes = new File(track.uri).size ?? 0;
  } catch {
    // Anbieter nennt keine Größe: ohne Bitrate anzeigen.
  }
  return {
    codec: ext === 'm4a' || ext === 'mp4' ? 'aac' : ext,
    bitrateKbps: bytes && track.durationSec ? Math.round((bytes * 8) / track.durationSec / 1000) : undefined,
  };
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
