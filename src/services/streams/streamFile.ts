import { Directory, File } from 'expo-file-system';

import { StreamResolver } from '@/services/StreamResolver';
import { extensionFor, fileBaseName, totalFromContentRange } from '@/services/downloadUtils';
import type { UnifiedItem } from '@/types/UnifiedItem';

import { fetchWithTimeout } from './fetchUtils';
import type { ResolvedStream, StreamQuality } from './types';

export const CHUNK = 512 * 1024;
const MAX_RESOLVES = 3;

interface Options {
  folder: Directory;
  /** Ohne Angabe: Streaming-Qualität aus den Einstellungen. */
  quality?: Exclude<StreamQuality, 'auto'>;
  signal: AbortSignal;
  withoutYouTube?: boolean;
  /** Angefangene Datei, an die angehängt wird. */
  resume?: { uri: string; total: number | null };
  /** Vor jedem Block: warten (Tempolimit) oder mit einem Fehler abbrechen. */
  beforeChunk: () => Promise<void>;
  onStart?: (uri: string, total: number | null) => Promise<void>;
  onProgress?: (bytes: number, total: number | null) => Promise<void>;
}

/**
 * Lädt einen Song in 512-KB-Blöcken in eine Datei (Downloads und Hör-Cache). Der Stream kommt vom StreamResolver,
 * also mit denselben Ausweichstufen wie beim Abspielen; abgelaufene Adressen werden neu geholt.
 */
export async function streamToFile(
  item: UnifiedItem,
  { folder, quality, signal, withoutYouTube, resume, beforeChunk, onStart, onProgress }: Options,
): Promise<{ file: File; bytes: number; stream: ResolvedStream }> {
  const exclude = new Set(['local', 'local:datei', 'local:cache']);
  const resolve = async () => {
    for (;;) {
      const r = await StreamResolver.resolve(item, { quality, exclude, signal, withoutYouTube, lossless: 'wait' });
      // HLS (Liste kleiner Stücke) und eigene Dateien lassen sich nicht als eine Datei laden.
      if (!r.stream.isLocal && !/mpegurl/i.test(r.stream.mimeType ?? '')) return r;
      exclude.add(r.attemptKey);
    }
  };
  let resolved = await resolve();
  let resolves = 1;

  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  const newFile = () => new File(folder, `${fileBaseName(item.id)}.${extensionFor(resolved.stream.mimeType, resolved.stream.url)}`);
  let file = resume ? new File(resume.uri) : newFile();
  if (!resume && file.exists) file.delete();
  let offset = file.exists ? file.size : 0;
  let total = resume?.total ?? null;
  /** Nach neuem Abruf (oder beim Fortsetzen) muss die Größe zur angefangenen Datei passen. */
  let verifyTotal = offset > 0;

  while (total === null || offset < total) {
    signal.throwIfAborted();
    await beforeChunk();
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
        if (file.exists) file.delete();
        file = newFile();
        offset = 0;
        total = null;
        continue;
      }
    }
    if (total === null) {
      total = size;
      await onStart?.(file.uri, total);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length === 0) throw new Error('Die Quelle hat eine leere Antwort geliefert.');
    if (!file.exists) file.create({ intermediates: true });
    await file.write(bytes, { append: true });
    offset += bytes.length;
    if (whole && total === null) total = offset;
    await onProgress?.(offset, total);
  }
  return { file, bytes: offset, stream: resolved.stream };
}
