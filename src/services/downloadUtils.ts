/** Reine Hilfsfunktionen des DownloadService (ohne native Module, Test: scripts/check-downloads.mts). */

/**
 * Gemeinsame Taktung aller Downloads: Jeder Block reserviert seine Sendezeit (Größe ÷ Limit) auf einer
 * gemeinsamen Uhr und wartet bis zum Beginn seines Fensters. So bleibt der Durchschnitt über alle
 * laufenden Downloads beim Limit. Ungenutzte Zeit wird nicht angespart (kein Nachholen in Spitzen).
 */
export function createRateLimiter(now: () => number = Date.now, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {
  let nextFree = 0;
  return async (bytes: number, bytesPerSec: number): Promise<void> => {
    if (!bytesPerSec) return;
    const t = now();
    const start = Math.max(t, nextFree);
    nextFree = start + (bytes / bytesPerSec) * 1000;
    if (start > t) await sleep(start - t);
  };
}

/** "bytes 0-524287/3456789" → 3456789 (null bei "*" oder fehlend). */
export function totalFromContentRange(header: string | null): number | null {
  const m = header?.match(/\/(\d+)\s*$/);
  return m ? Number(m[1]) : null;
}

/** Dateiendung zum Stream (der Player erkennt das Format am Inhalt, die Endung hilft anderen Apps). */
export function extensionFor(mimeType: string | undefined, url: string): string {
  const mime = (mimeType ?? '').toLowerCase();
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('mp4') || mime.includes('aac') || mime.includes('m4a')) return 'm4a';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('ogg') || mime.includes('opus')) return 'ogg';
  if (mime.includes('flac')) return 'flac';
  const fromUrl = url.split(/[?#]/)[0].match(/\.(mp3|m4a|aac|ogg|opus|flac|webm|wav)$/i)?.[1];
  return fromUrl?.toLowerCase() ?? 'audio';
}

/** Dateiname aus der Song-ID: lesbarer Teil + Prüfsumme (verschiedene IDs ergeben nie denselben Namen). */
export function fileBaseName(id: string): string {
  let hash = 5381;
  for (let i = 0; i < id.length; i++) hash = ((hash * 33) ^ id.charCodeAt(i)) >>> 0;
  return `${id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60)}-${hash.toString(36)}`;
}
