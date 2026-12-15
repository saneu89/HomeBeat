import { NetworkStateType, getNetworkStateAsync } from 'expo-network';
import { Platform } from 'react-native';

import { isDlna } from '../dlna/store';
import { playbackSettings } from '../playbackSettings';
import type { FormatCandidate, StreamQuality } from './types';

/** Zuordnung laut Abschnitt 6: Niedrig ≈ 64, Normal ≈ 128, Hoch ≈ 160 kbps, Beste = höchste Variante. */
export const QUALITY_TARGET_KBPS: Record<Exclude<StreamQuality, 'auto' | 'best'>, number> = {
  low: 64,
  normal: 128,
  high: 160,
};

/** Streaming-Qualität laut Einstellungen und Netz; „Auto“: WLAN/Ethernet → Beste, Mobilfunk/unbekannt → Normal. */
export async function streamingQuality(): Promise<Exclude<StreamQuality, 'auto'>> {
  const { wifiQuality, mobileQuality, dataSaver } = playbackSettings.get();
  const type = await getNetworkStateAsync().then((s) => s.type, () => undefined);
  if (type === NetworkStateType.WIFI || type === NetworkStateType.ETHERNET) return wifiQuality === 'auto' ? 'best' : wifiQuality;
  if (dataSaver) return 'low';
  return mobileQuality === 'auto' ? 'normal' : mobileQuality;
}

/** iOS und DLNA-Geräte spielen kein Opus/WebM zuverlässig → dort nur AAC/M4A/MP3 zulassen. */
export function isPlayableOnPlatform(mimeType: string): boolean {
  if (Platform.OS !== 'ios' && !isDlna()) return true;
  return !/webm|opus|ogg/i.test(mimeType);
}

/**
 * Wählt die Variante passend zur Qualität: bei „Beste“ die höchste Bitrate,
 * sonst die höchste Bitrate bis Ziel + 15 % (bzw. die niedrigste darüber, wenn es keine kleinere gibt).
 * Bei gleicher Bitrate wird AAC/M4A bevorzugt (breiteste Kompatibilität, auch für Cast).
 */
export function pickFormat<T extends FormatCandidate>(formats: T[], quality: Exclude<StreamQuality, 'auto'>): T | undefined {
  const usable = formats.filter((f) => isPlayableOnPlatform(f.mimeType) && f.bitrateKbps > 0);
  if (usable.length === 0) return undefined;
  const byBitrateDesc = [...usable].sort((a, b) => {
    if (b.bitrateKbps !== a.bitrateKbps) return b.bitrateKbps - a.bitrateKbps;
    return Number(/mp4|aac|m4a/i.test(b.mimeType)) - Number(/mp4|aac|m4a/i.test(a.mimeType));
  });
  if (quality === 'best') return byBitrateDesc[0];
  const limit = QUALITY_TARGET_KBPS[quality] * 1.15;
  return byBitrateDesc.find((f) => f.bitrateKbps <= limit) ?? byBitrateDesc[byBitrateDesc.length - 1];
}

/** "audio/webm; codecs=\"opus\"" → { mime: "audio/webm", codec: "opus" } */
export function splitMime(mime: string): { mime: string; codec?: string } {
  const [base, ...rest] = mime.split(';');
  const codecMatch = rest.join(';').match(/codecs="?([^",]+)/i);
  return { mime: base.trim(), codec: codecMatch?.[1]?.split('.')[0] };
}
