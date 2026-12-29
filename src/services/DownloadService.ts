import { Directory, File, Paths } from 'expo-file-system';
import { addNetworkStateListener, getNetworkStateAsync, NetworkStateType, type NetworkState } from 'expo-network';
import { useSyncExternalStore } from 'react';

import {
  deleteDownloadRows,
  getTrackItem,
  listDownloadRows,
  queueDownloads,
  queueFavorites,
  queueKeptPlaylists,
  updateDownload,
  type DownloadRow,
  type DownloadStatus,
} from '@/database/downloadRepo';
import { getSetting, setSetting } from '@/database/settingsRepo';
import type { UnifiedItem } from '@/types/UnifiedItem';
import { withoutToken } from '@/utils/redact';
import { formatBytes } from '@/utils/format';

import SystemModule from '../../modules/system/index';

import { createRateLimiter, fileBaseName } from './downloadUtils';
import { onFavoritesChanged } from './favoritesStore';
import { loadLyrics } from './LyricsService';
import { OFFLINE_MESSAGE, playbackSettings } from './playbackSettings';
import { StreamUnavailableError } from './StreamResolver';
import { CHUNK, streamToFile } from './streams/streamFile';
import type { StreamQuality } from './streams/types';
import { toast } from './toastStore';

/**
 * DownloadService (Phase 5): Warteschlange in der Tabelle `downloads`, Abruf in Blöcken über HTTP-Range
 * (Fortsetzen nach Abbruch = an die vorhandene Datei anhängen), gemeinsames Tempolimit, WLAN-Regel,
 * Speicher-Obergrenze. Der Stream kommt vom StreamResolver – also dieselben Ausweichstufen wie beim Abspielen.
 * Läuft nur, solange die App läuft (im Vordergrund oder während Musik spielt).
 */

export interface DownloadSettings {
  wifiOnly: boolean;
  /** MB/s, 0 = unbegrenzt */
  speedMBs: 0 | 5 | 2 | 1;
  parallel: number;
  /** GB, 0 = unbegrenzt */
  limitGB: 0 | 2 | 5 | 10 | 20;
  quality: Extract<StreamQuality, 'normal' | 'high' | 'best'>;
  /** Songs unter den Favoriten automatisch offline speichern. */
  favorites: boolean;
  /** Wohin neue Downloads kommen; vorhandene bleiben, wo sie sind. */
  storage: 'phone' | 'sd';
}

export const DEFAULT_DOWNLOAD_SETTINGS: DownloadSettings = { wifiOnly: true, speedMBs: 0, parallel: 2, limitGB: 0, quality: 'high', favorites: false, storage: 'phone' };
export const DOWNLOAD_SETTINGS_KEY = 'downloads';

export interface DownloadInfo {
  status: DownloadStatus;
  done: number;
  total: number | null;
  error?: string;
  artworkUri?: string;
}

/** Warum gerade nichts lädt. */
export type DownloadBlock = 'offlineMode' | 'wifi' | 'offline' | 'limit' | 'sd' | 'disk' | null;

const MB = 1024 * 1024;
const MIN_FREE_BYTES = 200 * MB;

/** SD-Karte, falls eine eingelegt ist (Modul `system`, APK ab 0.6.0). */
const sdCard = () => SystemModule?.sdCard() ?? null;
/** Ordner für neue Downloads. */
function dir(): Directory {
  if (settings.storage === 'phone') return new Directory(Paths.document, 'downloads');
  const card = sdCard();
  if (!card) throw new Error('Die SD-Karte fehlt.');
  return new Directory(card.uri, 'downloads');
}
/** Alle Ordner, in denen Downloads liegen können. */
const allDirs = () => [Paths.document.uri, sdCard()?.uri].filter((uri) => !!uri).map((uri) => new Directory(uri!, 'downloads'));
const freeBytes = () => (settings.storage === 'sd' ? (sdCard()?.free ?? 0) : Paths.availableDiskSpace);

let settings: DownloadSettings = DEFAULT_DOWNLOAD_SETTINGS;
let infos = new Map<string, DownloadInfo>();
let block: DownloadBlock = null;
let network: NetworkState | null = null;
let version = 0;
let started: Promise<void> | undefined;
/** Läuft gerade Musik? Dann höchstens ein YouTube-Download daneben. */
let playing = false;
/** Nur die Kennung ist bekannt: Alles ohne eigenen Stream (Deezer, Import) kommt ebenfalls meist von YouTube. */
const OTHER_SOURCES = /^(jamendo|archive|librivox|openverse|hearthis|fyyd|itunes|audius|jiosaavn|sc):/;
const isYouTube = (id: string) => !OTHER_SOURCES.test(id);
const tasks = new Map<string, { ctrl: AbortController; finished: Promise<void> }>();
const limiter = createRateLimiter();

const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const emit = () => {
  version++;
  listeners.forEach((l) => l());
};
let emitTimer: ReturnType<typeof setTimeout> | null = null;
/** Fortschritt höchstens ~3× pro Sekunde melden. */
const emitSoon = () => {
  emitTimer ??= setTimeout(() => {
    emitTimer = null;
    emit();
  }, 300);
};

function setInfo(id: string, info: DownloadInfo, soon = false) {
  infos = new Map(infos).set(id, info);
  if (soon) emitSoon();
  else emit();
}

const rowToInfo = (r: DownloadRow): DownloadInfo => ({
  // Beim letzten Beenden unterbrochen → wieder in die Warteschlange.
  status: r.status === 'downloading' ? 'queued' : r.status,
  done: r.bytes_done,
  total: r.bytes_total,
  error: r.error ? withoutToken(r.error) : undefined, // ältere Fassungen haben das Token mitgespeichert
  artworkUri: r.artwork_uri ?? undefined,
});

async function reload() {
  const rows = await listDownloadRows();
  infos = new Map(rows.map((r) => [r.track_id, tasks.has(r.track_id) ? (infos.get(r.track_id) ?? rowToInfo(r)) : rowToInfo(r)]));
  emit();
}

const usedBytes = () => {
  let sum = 0;
  for (const i of infos.values()) sum += i.done;
  return sum;
};

function currentBlock(): DownloadBlock {
  if (playbackSettings.get().offlineMode) return 'offlineMode';
  if (network?.isConnected === false || network?.type === NetworkStateType.NONE) return 'offline';
  if (settings.wifiOnly && network && network.type !== NetworkStateType.WIFI && network.type !== NetworkStateType.ETHERNET) return 'wifi';
  if (settings.limitGB && usedBytes() + CHUNK > settings.limitGB * 1024 * MB) return 'limit';
  if (settings.storage === 'sd' && !sdCard()) return 'sd';
  if (freeBytes() < MIN_FREE_BYTES) return 'disk';
  return null;
}

class BlockedError extends Error {}

/** Startet Downloads bis zur eingestellten Anzahl; hält alle an, sobald etwas dagegen spricht. */
function pump() {
  const next = currentBlock();
  if (next !== block) {
    block = next;
    const waiting = [...infos.values()].some((i) => i.status === 'queued' || i.status === 'downloading');
    if (next === 'limit' && waiting) toast.show(`Speicher-Obergrenze (${settings.limitGB} GB) erreicht – Downloads pausiert.`, 5000);
    if (next === 'disk' && waiting) toast.show('Kaum noch freier Speicher – Downloads pausiert.', 5000);
    emit();
  }
  if (block) {
    for (const t of tasks.values()) t.ctrl.abort(new BlockedError());
    return;
  }
  const youTube = [...tasks.keys()].filter(isYouTube);
  // Die übrigen warten und machen später an derselben Stelle weiter.
  if (playing) for (const id of youTube.slice(1)) tasks.get(id)!.ctrl.abort(new BlockedError());
  let room = playing ? 1 - youTube.length : Infinity;
  for (const [id, info] of infos) {
    if (tasks.size >= settings.parallel) break;
    if (info.status !== 'queued' || tasks.has(id) || (isYouTube(id) && room-- <= 0)) continue;
    start(id);
  }
}

function start(id: string) {
  const ctrl = new AbortController();
  const finished = run(id, ctrl.signal).finally(() => {
    tasks.delete(id);
    pump();
  });
  tasks.set(id, { ctrl, finished });
}

async function run(id: string, signal: AbortSignal) {
  const info = infos.get(id);
  if (!info) return;
  setInfo(id, { ...info, status: 'downloading', error: undefined });
  try {
    await updateDownload(id, { status: 'downloading', error: null });
    const item = await getTrackItem(id);
    if (!item) throw new Error('Song nicht mehr in der Datenbank.');
    if (item.isLive) throw new Error('Live-Sendungen lassen sich nicht herunterladen.');
    const row = (await listDownloadRows()).find((r) => r.track_id === id);
    await download(item, row, signal);
  } catch (e) {
    if (!infos.has(id)) return; // entfernt
    if (signal.aborted) {
      // Pausiert (WLAN weg, Grenze erreicht …): später an derselben Stelle weiter.
      const cur = infos.get(id)!;
      setInfo(id, { ...cur, status: 'queued' });
      await updateDownload(id, { status: 'queued' }).catch(() => undefined);
      return;
    }
    const failures = e instanceof StreamUnavailableError ? e.failures : [];
    const error = withoutToken([e instanceof Error ? e.message : String(e), ...failures].join('\n')).slice(0, 2000);
    setInfo(id, { ...infos.get(id)!, status: 'error', error });
    await updateDownload(id, { status: 'error', error }).catch(() => undefined);
  }
}

async function download(item: UnifiedItem, row: DownloadRow | undefined, signal: AbortSignal) {
  const folder = dir();
  let lastSaved = row?.bytes_done ?? 0;
  const { file, bytes, stream } = await streamToFile(item, {
    folder,
    quality: settings.quality,
    signal,
    resume: row?.file_uri ? { uri: row.file_uri, total: row.bytes_total } : undefined,
    beforeChunk: async () => {
      if (settings.limitGB && usedBytes() + CHUNK > settings.limitGB * 1024 * MB) throw abortAll();
      await limiter(CHUNK, settings.speedMBs * MB);
    },
    onStart: (file_uri, bytes_total) => updateDownload(item.id, { file_uri, bytes_total }),
    onProgress: async (done, total) => {
      setInfo(item.id, { ...infos.get(item.id)!, done, total }, true);
      if (Math.abs(done - lastSaved) < 4 * MB) return;
      lastSaved = done;
      await updateDownload(item.id, { bytes_done: done });
    },
  });

  let artworkUri: string | undefined;
  if (item.artworkUrl?.startsWith('http')) {
    try {
      const art = new File(folder, `${fileBaseName(item.id)}.jpg`);
      if (art.exists) art.delete();
      artworkUri = (await File.downloadFileAsync(item.artworkUrl, art)).uri;
    } catch {
      // Ohne Cover: Liste zeigt das Symbol.
    }
  }
  await updateDownload(item.id, {
    status: 'done',
    file_uri: file.uri,
    bytes_done: bytes,
    bytes_total: bytes,
    bitrate_kbps: stream.bitrateKbps ?? null,
    codec: stream.codec ?? null,
    loudness_db: stream.loudnessDb ?? null,
    artwork_uri: artworkUri ?? null,
    error: null,
  });
  loadLyrics(item).catch(() => undefined); // ohne Text bleibt der Download trotzdem fertig
  setInfo(item.id, { status: 'done', done: bytes, total: bytes, artworkUri });
}

function abortAll(): BlockedError {
  pump();
  return new BlockedError();
}

function deleteFiles(id: string) {
  const base = fileBaseName(id);
  for (const folder of allDirs()) {
    if (!folder.exists) continue;
    for (const entry of folder.list()) if (entry instanceof File && entry.name.startsWith(`${base}.`)) entry.delete();
  }
}

/** Was automatisch offline sein soll, aber noch fehlt: Playlists mit „Offline speichern“, auf Wunsch die Favoriten. */
async function syncWanted(): Promise<void> {
  if (!started) return;
  await queueKeptPlaylists();
  if (settings.favorites) await queueFavorites();
  await reload();
  pump();
}

async function startUp(): Promise<void> {
  settings = await loadDownloadSettings();
  network = await getNetworkStateAsync().catch(() => null);
  addNetworkStateListener((state) => {
    network = state;
    pump();
  });
  playbackSettings.subscribe(pump);
  onFavoritesChanged(() => {
    if (settings.favorites) syncWanted().catch(() => undefined);
  });
  await syncWanted();
}

export const DownloadService = {
  /** Beim App-Start: Einstellungen und Warteschlange laden, Netz beobachten, unterbrochene Downloads fortsetzen. */
  init: (): Promise<void> => (started ??= startUp()),

  async add(items: UnifiedItem[]): Promise<void> {
    const songs = items.filter((i) => !i.isLive && i.source !== 'local' && i.type !== 'station');
    if (songs.length === 0) return;
    await queueDownloads(songs);
    await reload();
    pump();
  },

  /** Entfernt Downloads (auch laufende) samt Dateien. */
  async remove(ids: string[]): Promise<void> {
    const running = ids.map((id) => tasks.get(id)).filter((t) => !!t);
    infos = new Map(infos);
    for (const id of ids) infos.delete(id);
    emit();
    for (const t of running) t.ctrl.abort();
    await Promise.all(running.map((t) => t.finished.catch(() => undefined)));
    const wanted = new Set(ids);
    // Dateinamen aus der Tabelle: nach dem Import-Abgleich gehört die Datei zur alten Song-ID.
    const uris = (await listDownloadRows()).filter((r) => wanted.has(r.track_id)).flatMap((r) => [r.file_uri, r.artwork_uri]);
    await deleteDownloadRows(ids);
    for (const uri of uris) {
      const f = uri ? new File(uri) : null;
      if (f?.exists) f.delete();
    }
    for (const id of ids) deleteFiles(id);
    pump();
  },

  async removeAll(): Promise<void> {
    const running = [...tasks.values()];
    infos = new Map();
    emit();
    for (const t of running) t.ctrl.abort();
    await Promise.all(running.map((t) => t.finished.catch(() => undefined)));
    await deleteDownloadRows('all');
    for (const folder of allDirs()) if (folder.exists) folder.delete();
    pump();
  },

  /** Fehlgeschlagene erneut versuchen. */
  async retry(ids: string[]): Promise<void> {
    for (const id of ids) {
      const info = infos.get(id);
      if (info?.status !== 'error') continue;
      setInfo(id, { ...info, status: 'queued', error: undefined });
      await updateDownload(id, { status: 'queued', error: null });
    }
    pump();
  },

  /** Nach Änderungen an Playlists: Songs der Playlists mit „Offline speichern“ nachladen. */
  syncPlaylists: syncWanted,

  /** Nach dem Wiederherstellen einer Sicherung. */
  async reloadSettings(): Promise<void> {
    settings = await loadDownloadSettings();
    await syncWanted();
  },

  async setSettings(next: DownloadSettings): Promise<void> {
    const favoritesOn = next.favorites && !settings.favorites;
    settings = next;
    await setSetting(DOWNLOAD_SETTINGS_KEY, JSON.stringify(next));
    for (const t of tasks.values()) t.ctrl.abort(); // laufende mit neuer Anzahl/Qualität neu einteilen
    emit();
    if (favoritesOn) await syncWanted();
    else pump();
  },

  /** Vom Player: Musik läuft oder nicht. */
  setPlaying(next: boolean) {
    if (playing === next) return;
    playing = next;
    if (started) pump();
  },

  settings: () => settings,
  infoFor: (id: string) => infos.get(id),
  /** Warum gerade nichts lädt (null = läuft). */
  block: () => block,
  /** Cover-Datei eines fertigen Downloads (für Benachrichtigung und Listen ohne Netz). */
  artworkFor: (id: string) => infos.get(id)?.artworkUri,
  usedBytes,
  freeBytes,
  sdCard,
  describeBlock(b: DownloadBlock): string | null {
    switch (b) {
      case 'offlineMode':
        return `${OFFLINE_MESSAGE} Downloads gehen weiter, sobald du ihn ausschaltest.`;
      case 'wifi':
        return 'Wartet auf WLAN („Nur über WLAN“ ist an).';
      case 'offline':
        return 'Keine Verbindung – Downloads pausiert.';
      case 'limit':
        return `Speicher-Obergrenze erreicht (${formatBytes(usedBytes())} von ${settings.limitGB} GB).`;
      case 'sd':
        return 'Die SD-Karte fehlt. Leg sie wieder ein oder wähle in den Einstellungen den Speicher des Handys.';
      case 'disk':
        return settings.storage === 'sd' ? 'Kaum noch freier Speicher auf der SD-Karte.' : 'Kaum noch freier Speicher auf dem Handy.';
      default:
        return null;
    }
  },
};

export async function loadDownloadSettings(): Promise<DownloadSettings> {
  try {
    const raw = await getSetting(DOWNLOAD_SETTINGS_KEY);
    const saved: DownloadSettings = { ...DEFAULT_DOWNLOAD_SETTINGS, ...(raw ? (JSON.parse(raw) as Partial<DownloadSettings>) : {}) };
    // Sicherung von einem Android-Handy mit SD-Karte auf einem iPhone: sonst warten alle Downloads auf die Karte.
    return SystemModule ? saved : { ...saved, storage: 'phone' };
  } catch {
    return DEFAULT_DOWNLOAD_SETTINGS;
  }
}

/** Zustand eines Songs (undefined = nicht heruntergeladen). */
export const useDownload = (id: string | undefined) => useSyncExternalStore(subscribe, () => (id ? infos.get(id) : undefined));
export const useDownloadInfos = () => useSyncExternalStore(subscribe, () => infos);
export const useDownloadBlock = () => useSyncExternalStore(subscribe, () => block);
export const useDownloadSettings = () => useSyncExternalStore(subscribe, () => settings);

/** Zusammenfassung für „Offline speichern“ einer Liste. */
/** Ändert sich, wenn ein Download dazukommt, fertig wird oder wegfällt – nicht bei jedem Fortschritt. */
let statusKey = '';
let statusVersion = -1;
export const useDownloadStatusKey = () =>
  useSyncExternalStore(subscribe, () => {
    if (statusVersion !== version) {
      statusVersion = version;
      let done = 0;
      for (const info of infos.values()) if (info.status === 'done') done++;
      statusKey = `${infos.size}/${done}`;
    }
    return statusKey;
  });

export function useDownloadSummary(ids: string[]): { done: number; pending: number; total: number } {
  // Die Map wird bei jeder Änderung ersetzt – als Wert genutzt, rechnet der React Compiler neu.
  const map = useSyncExternalStore(subscribe, () => infos);
  let done = 0;
  let pending = 0;
  for (const id of ids) {
    const s = map.get(id)?.status;
    if (s === 'done') done++;
    else if (s) pending++;
  }
  return { done, pending, total: ids.length };
}
