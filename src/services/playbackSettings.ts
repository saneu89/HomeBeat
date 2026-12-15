import { useSyncExternalStore } from 'react';

import { setSetting } from '@/database/settingsRepo';
import { readSettingSync } from '@/database/settingsSync';
import type { UnifiedItem } from '@/types/UnifiedItem';

import type { EqPreset } from './equalizer';
import type { StreamQuality } from './streams/types';

export type LoudnessLevel = 'off' | 'quiet' | 'normal' | 'loud';

/** Einstellungen unter „Wiedergabe & Sound“ und der Offline-Modus (settings-Schlüssel `playback`, auch in der Sicherung). */
export interface PlaybackSettings {
  /** An = andere Apps (TikTok, Instagram …) pausieren HomeBeat nicht; Anrufe trotzdem (AudioPlayerService). */
  mixWithOthers: boolean;
  wifiQuality: StreamQuality;
  mobileQuality: StreamQuality;
  /** Mobilfunk fest auf „Niedrig“, überall kleinere Cover. */
  dataSaver: boolean;
  loudness: LoudnessLevel;
  hideExplicit: boolean;
  /** Nur Downloads und Dateien auf dem Handy, keine Abfragen im Netz. */
  offlineMode: boolean;
  /** So viel Platz (MB) dürfen zwischengespeicherte gehörte Songs belegen. */
  cacheMB: 256 | 512 | 1024 | 2048;
  /** Nach dem letzten Song der Warteschlange mit ähnlichen weitermachen. */
  autoplay: boolean;
  /** Große Fläche im Vollbild-Player (Einstellungen → Darstellung). */
  playerView: 'cover' | 'lyrics';
  /** Beim Verbinden mit einem Bluetooth-Gerät weiterspielen, solange HomeBeat noch läuft. */
  bluetoothResume: boolean;
  eqPreset: EqPreset;
  /** Fünf Werte in dB, gelten bei „Eigene“. */
  eqGains: number[];
}

const KEY = 'playback';
const DEFAULTS: PlaybackSettings = {
  mixWithOthers: false,
  wifiQuality: 'auto',
  mobileQuality: 'auto',
  dataSaver: false,
  loudness: 'off',
  hideExplicit: false,
  offlineMode: false,
  cacheMB: 512,
  autoplay: true,
  playerView: 'cover',
  bluetoothResume: false,
  eqPreset: 'aus',
  eqGains: [],
};

export const OFFLINE_MESSAGE = 'Der Offline-Modus ist an.';

/** Synchron, weil der Player beim Start damit eingerichtet wird. */
function read(): PlaybackSettings {
  try {
    return { ...DEFAULTS, ...JSON.parse(readSettingSync(KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
}

let current: PlaybackSettings | undefined;
const listeners = new Set<() => void>();
const apply = (next: PlaybackSettings) => {
  current = next;
  listeners.forEach((l) => l());
};

export const playbackSettings = {
  get: (): PlaybackSettings => (current ??= read()),
  /** Wirkt sofort; das Versprechen gilt dem Speichern. */
  set(patch: Partial<PlaybackSettings>): Promise<void> {
    apply({ ...playbackSettings.get(), ...patch });
    return setSetting(KEY, JSON.stringify(current));
  },
  /** Nach dem Wiederherstellen einer Sicherung. */
  reload: () => apply(read()),
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export const usePlaybackSettings = () => useSyncExternalStore(playbackSettings.subscribe, playbackSettings.get);

/** „Anstößige Inhalte ausblenden“: Songs mit „E“ fallen weg. Alben bleiben, in ihnen fehlen dann die Songs. */
export const allowedItems = (items: UnifiedItem[]): UnifiedItem[] =>
  playbackSettings.get().hideExplicit ? items.filter((i) => i.type !== 'track' || !i.isExplicit) : items;

export async function* allowedPages(pages: AsyncGenerator<UnifiedItem[], void, void>): AsyncGenerator<UnifiedItem[], void, void> {
  for await (const page of pages) yield allowedItems(page);
}

/** Abstand zur Bezugslautstärke von YouTube (dB). Lauter als das Original geht nicht, der Player kann nur absenken. */
const LOUDNESS_OFFSET_DB: Record<Exclude<LoudnessLevel, 'off'>, number> = { quiet: -5, normal: 0, loud: 3 };

/** „Lautstärke angleichen“: Lautstärke des Players (0–1) für einen Song mit der Lautheit laut Quelle. */
export function volumeFor(loudnessDb: number | undefined, level: LoudnessLevel): number {
  if (level === 'off') return 1;
  const gainDb = (LOUDNESS_OFFSET_DB[level] ?? 0) - (loudnessDb ?? 0);
  return Math.min(1, 10 ** (gainDb / 20));
}

/** Datensparmodus: YouTube- und Deezer-Cover in rund 240 statt 1000–1200 Pixeln. */
export const smallCover = (url: string) =>
  url.replace(/=w\d+-h\d+/, '=w240-h240').replace(/(dzcdn\.net\/.*\/)\d+x\d+-/, '$1250x250-');
