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
import { formatBytes } from '@/utils/format';

import { createRateLimiter, extensionFor, fileBaseName, totalFromContentRange } from './downloadUtils';
import { onFavoritesChanged } from './favoritesStore';
import { OFFLINE_MESSAGE, playbackSettings } from './playbackSettings';
import { StreamResolver, StreamUnavailableError } from './StreamResolver';
import { fetchWithTimeout } from './streams/fetchUtils';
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
}

export const DEFAULT_DOWNLOAD_SETTINGS: DownloadSettings = { wifiOnly: true, speedMBs: 0, parallel: 2, limitGB: 0, quality: 'high', favorites: false };
export const DOWNLOAD_SETTINGS_KEY = 'downloads';

export interface DownloadInfo {
  status: DownloadStatus;
  done: number;
  total: number | null;
  error?: string;
  artworkUri?: string;
}

/** Warum gerade nichts lädt. */
export type DownloadBlock = 'offlineMode' | 'wifi' | 'offline' | 'limit' | 'disk' | null;

const MB = 1024 * 1024;
const CHUNK = 512 * 1024;
const MIN_FREE_BYTES = 200 * MB;
const MAX_RESOLVES = 3;

const dir = () => new Directory(Paths.document, 'downloads');

let settings: DownloadSettings = DEFAULT_DOWNLOAD_SETTINGS;
let infos = new Map<string, DownloadInfo>();
let block: DownloadBlock = null;
let network: NetworkState | null = null;
let version = 0;
let started = false;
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
  error: r.error ?? undefined,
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
  if (Paths.availableDiskSpace < MIN_FREE_BYTES) return 'disk';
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
  for (const [id, info] of infos) {
    if (tasks.size >= settings.parallel) break;
    if (info.status === 'queued' && !tasks.has(id)) start(id);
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
    const error = [e instanceof Error ? e.message : String(e), ...failures].join('\n').slice(0, 2000);
    setInfo(id, { ...infos.get(id)!, status: 'error', error });
    await updateDownload(id, { status: 'error', error }).catch(() => undefined);
  }
}

async function download(item: UnifiedItem, row: DownloadRow | undefined, signal: AbortSignal) {
  const exclude = new Set(['local', 'local:datei']);
  const resolve = async () => {
    for (;;) {
      const r = await StreamResolver.resolve(item, { quality: settings.quality, exclude, signal });
      // HLS (Liste kleiner Stücke) und eigene Dateien lassen sich nicht als eine Datei laden.
      if (!r.stream.isLocal && !/mpegurl/i.test(r.stream.mimeType ?? '')) return r;
      exclude.add(r.attemptKey);
    }
  };
  let resolved = await resolve();
  let resolves = 1;

  const folder = dir();
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  const newFile = () => new File(folder, `${fileBaseName(item.id)}.${extensionFor(resolved.stream.mimeType, resolved.stream.url)}`);
  let file = row?.file_uri ? new File(row.file_uri) : newFile();
  let offset = file.exists ? file.size : 0;
  let total = row?.bytes_total ?? null;
  /** Nach neuem Abruf (oder beim Fortsetzen) muss die Größe zur angefangenen Datei passen. */
  let verifyTotal = offset > 0;
  let lastSaved = offset;

  const restart = () => {
    if (file.exists) file.delete();
    file = newFile();
    offset = 0;
    total = null;
  };

  while (total === null || offset < total) {
    signal.throwIfAborted();
    if (settings.limitGB && usedBytes() + CHUNK > settings.limitGB * 1024 * MB) throw abortAll();
    await limiter(CHUNK, settings.speedMBs * MB);
    const res = await fetchWithTimeout(resolved.stream.url, {
      headers: { ...resolved.stream.headers, Range: `bytes=${offset}-${offset + CHUNK - 1}` },
      timeoutMs: 30_000,
      signal,
    });
    const whole = res.status === 200 && offset === 0; // Server ohne Range-Unterstützung: alles auf einmal
    if (res.status !== 206 && !whole) {
      res.body?.cancel().catch(() => undefined);
      // Adresse abgelaufen oder gesperrt: neu holen, beim letzten Mal einen anderen Weg.
      if (resolves >= MAX_RESOLVES) throw new Error(`HTTP ${res.status} beim Herunterladen (${resolved.attemptKey})`);
      StreamResolver.invalidate(item.id);
      if (resolves === MAX_RESOLVES - 1) exclude.add(resolved.attemptKey);
      resolved = await resolve();
      resolves++;
      verifyTotal = offset > 0;
      continue;
    }
    const size = whole ? Number(res.headers.get('content-length')) || null : totalFromContentRange(res.headers.get('content-range'));
    if (verifyTotal) {
      verifyTotal = false;
      if (size === null || size !== total) {
        // Anderes Format als die angefangene Datei → von vorn.
        res.body?.cancel().catch(() => undefined);
        restart();
        continue;
      }
    }
    if (total === null) {
      total = size;
      await updateDownload(item.id, { file_uri: file.uri, bytes_total: total });
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length === 0) throw new Error('Die Quelle hat eine leere Antwort geliefert.');
    if (!file.exists) file.create({ intermediates: true });
    await file.write(bytes, { append: true });
    offset += bytes.length;
    if (whole && total === null) total = offset;
    setInfo(item.id, { ...infos.get(item.id)!, done: offset, total }, true);
    if (offset - lastSaved >= 4 * MB) {
      lastSaved = offset;
      await updateDownload(item.id, { bytes_done: offset });
    }
  }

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
  const { stream } = resolved;
  await updateDownload(item.id, {
    status: 'done',
    file_uri: file.uri,
    bytes_done: offset,
    bytes_total: offset,
    bitrate_kbps: stream.bitrateKbps ?? null,
    codec: stream.codec ?? null,
    loudness_db: stream.loudnessDb ?? null,
    artwork_uri: artworkUri ?? null,
    error: null,
  });
  setInfo(item.id, { status: 'done', done: offset, total: offset, artworkUri });
}

function abortAll(): BlockedError {
  pump();
  return new BlockedError();
}

function deleteFiles(id: string) {
  const base = fileBaseName(id);
  const folder = dir();
  if (!folder.exists) return;
  for (const entry of folder.list()) if (entry instanceof File && entry.name.startsWith(`${base}.`)) entry.delete();
}

/** Was automatisch offline sein soll, aber noch fehlt: Playlists mit „Offline speichern“, auf Wunsch die Favoriten. */
async function syncWanted(): Promise<void> {
  if (!started) return;
  await queueKeptPlaylists();
  if (settings.favorites) await queueFavorites();
  await reload();
  pump();
}

export const DownloadService = {
  /** Beim App-Start: Einstellungen und Warteschlange laden, Netz beobachten, unterbrochene Downloads fortsetzen. */
  async init(): Promise<void> {
    if (started) return;
    started = true;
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
  },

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
    const folder = dir();
    if (folder.exists) folder.delete();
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

  settings: () => settings,
  infoFor: (id: string) => infos.get(id),
  /** Warum gerade nichts lädt (null = läuft). */
  block: () => block,
  /** Cover-Datei eines fertigen Downloads (für Benachrichtigung und Listen ohne Netz). */
  artworkFor: (id: string) => infos.get(id)?.artworkUri,
  usedBytes,
  freeBytes: () => Paths.availableDiskSpace,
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
      case 'disk':
        return 'Kaum noch freier Speicher auf dem Handy.';
      default:
        return null;
    }
  },
};

export async function loadDownloadSettings(): Promise<DownloadSettings> {
  try {
    const raw = await getSetting(DOWNLOAD_SETTINGS_KEY);
    return { ...DEFAULT_DOWNLOAD_SETTINGS, ...(raw ? (JSON.parse(raw) as Partial<DownloadSettings>) : {}) };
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
