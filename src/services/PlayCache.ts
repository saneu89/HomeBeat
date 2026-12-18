import { Directory, File, Paths } from 'expo-file-system';
import { getNetworkStateAsync, NetworkStateType } from 'expo-network';

import { addCachedPlay, deleteCachedPlay, getCachedPlay, listCachedPlays } from '@/database/playCacheRepo';
import { upsertTrack } from '@/database/trackRepo';
import type { UnifiedItem } from '@/types/UnifiedItem';

import { playbackSettings } from './playbackSettings';
import { StreamResolver } from './StreamResolver';
import { streamToFile } from './streams/streamFile';

/**
 * Hör-Cache: Zu Ende gehörte Songs werden im WLAN noch einmal als Datei geladen (der Player selbst kann seinen
 * Puffer nicht nach Song-ID ablegen, siehe CLAUDE.md) und beim nächsten Mal von dort gespielt. Liegt im Cache-Ordner
 * der App, den Android bei Platzmangel leeren darf. Ist „Cache-Größe“ erreicht, fällt das am längsten nicht Gehörte weg.
 * Von YouTube wird dafür nichts geladen: Doppelte Abrufe erhöhen das Risiko, dass YouTube sperrt (Plan v9.1).
 */

const MB = 1024 * 1024;
const MIN_FREE_BYTES = 200 * MB;

const dir = () => new Directory(Paths.cache, 'songs');
/** Songs nacheinander laden: nie mehr als ein Abruf neben der Wiedergabe. */
let chain: Promise<void> = Promise.resolve();
let ctrl = new AbortController();

async function assertAllowed(): Promise<void> {
  const { type } = await getNetworkStateAsync();
  if (type !== NetworkStateType.WIFI && type !== NetworkStateType.ETHERNET) throw new Error('Kein WLAN');
  if (Paths.availableDiskSpace < MIN_FREE_BYTES) throw new Error('Kaum noch freier Speicher');
}

async function store(item: UnifiedItem, signal: AbortSignal): Promise<void> {
  if (signal.aborted || (await getCachedPlay(item.id))) return;
  await assertAllowed();
  let uri: string | undefined;
  try {
    const { file, bytes, stream } = await streamToFile(item, {
      folder: dir(),
      signal,
      withoutYouTube: true,
      beforeChunk: assertAllowed,
      onStart: async (u) => {
        uri = u;
      },
    });
    signal.throwIfAborted();
    await upsertTrack(item);
    await addCachedPlay({
      track_id: item.id,
      file_uri: file.uri,
      bytes,
      source: stream.source,
      bitrate_kbps: stream.bitrateKbps ?? null,
      codec: stream.codec ?? null,
      loudness_db: stream.loudnessDb ?? null,
    });
  } catch (e) {
    const partial = uri ? new File(uri) : null;
    if (partial?.exists) partial.delete();
    throw e;
  }
  StreamResolver.invalidate(item.id); // sonst ginge die noch gemerkte Stream-Adresse vor
  await PlayCache.trim();
}

export const PlayCache = {
  /** Nach dem regulären Ende eines gestreamten Songs. Klappt es nicht, wird er beim nächsten Mal wieder gestreamt. */
  keep(item: UnifiedItem): Promise<void> {
    if (item.type !== 'track' || item.isLive) return Promise.resolve();
    const { signal } = ctrl;
    return (chain = chain.then(() => store(item, signal)).catch(() => undefined));
  },

  async remove(id: string): Promise<void> {
    const row = await getCachedPlay(id);
    if (!row) return;
    await deleteCachedPlay(id);
    new File(row.file_uri).delete();
  },

  /** Auf die eingestellte Cache-Größe kürzen, am längsten nicht gehörte Songs zuerst. */
  async trim(): Promise<void> {
    const rows = await listCachedPlays();
    let sum = rows.reduce((n, r) => n + r.bytes, 0);
    for (const row of rows) {
      if (sum <= playbackSettings.get().cacheMB * MB) return;
      await PlayCache.remove(row.track_id);
      sum -= row.bytes;
    }
  },

  async clear(): Promise<void> {
    ctrl.abort();
    ctrl = new AbortController();
    await chain;
    for (const row of await listCachedPlays()) await deleteCachedPlay(row.track_id);
    const folder = dir();
    if (folder.exists) folder.delete();
  },
};
