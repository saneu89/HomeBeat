import type { UnifiedItem } from '@/types/UnifiedItem';

/** 245 → "4:05", 3725 → "1:02:05" */
export function formatDuration(totalSec?: number): string {
  if (totalSec === undefined || !Number.isFinite(totalSec) || totalSec <= 0) return '';
  const s = Math.round(totalSec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Bytes → "412 MB" / "1,2 GB" (deutsches Zahlenformat). */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toLocaleString('de-DE', { maximumFractionDigits: 1 })} GB`;
}

export function pluralize(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** „Rock & Pop • Deutschland • 128 kbps MP3“ */
export function stationSubtitle(s: UnifiedItem): string {
  const quality = [s.bitrateKbps && `${s.bitrateKbps} kbps`, s.codec].filter(Boolean).join(' ');
  return [s.artist, s.album, quality].filter(Boolean).join(' • ');
}

/** Gesamtdauer („48 Min.“, „1 Std. 12 Min.“); leer, wenn die Dauer eines Titels fehlt. */
export function formatTotalDuration(items: UnifiedItem[]): string {
  if (items.length === 0 || items.some((i) => !i.durationSec)) return '';
  const min = Math.max(1, Math.round(items.reduce((sum, i) => sum + i.durationSec!, 0) / 60));
  return min < 60 ? `${min} Min.` : `${Math.floor(min / 60)} Std. ${min % 60} Min.`;
}

/** „mp4a“ → „AAC“, „opus“ → „Opus“, sonst Großbuchstaben („FLAC“, „MP3“). */
export const codecLabel = (codec: string): string => (/^(mp4a|aac|m4a)/i.test(codec) ? 'AAC' : /^opus/i.test(codec) ? 'Opus' : codec.toUpperCase());
