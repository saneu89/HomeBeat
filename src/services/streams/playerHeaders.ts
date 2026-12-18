import { Platform } from 'react-native';

import type { ResolvedStream } from './types';

/**
 * Kopfzeilen für den Player. Media3 fragt am Anfang einer Datei ohne `Range` (HttpUtil.buildRangeRequestHeader), und genau solche
 * Abrufe bremst YouTube auf rund 31 KB/s statt mehrerer MB/s (gemessen 18.12.2026) → Ruckeln. `bytes=0-` fordert dieselbe Datei
 * ungebremst an. Beim Springen setzt Media3 sein eigenes `Range`, das geht vor. Nur Android: AVPlayer setzt es immer selbst.
 */
export function playerHeaders({ url, headers, mimeType }: ResolvedStream): Record<string, string> | undefined {
  const youtube = /^https:\/\/[\w.-]+\.googlevideo\.com\//.test(url) && !/mpegurl/i.test(mimeType ?? '');
  return youtube && Platform.OS === 'android' ? { ...headers, Range: 'bytes=0-' } : headers;
}
