import TrackPlayer from '@rntp/player';

import SystemModule from '../../modules/system/index';
import { playbackSettings, type PlaybackSettings } from './playbackSettings';

/** Regler des Equalizers; ihre Tonhöhen kennt auch modules/system (SoundEqualizer.kt). */
export const EQ_BANDS = ['60 Hz', '230 Hz', '910 Hz', '3,6 kHz', '14 kHz'];
export const EQ_MAX_DB = 12;

export const EQ_PRESETS = {
  aus: { label: 'Aus', gains: [0, 0, 0, 0, 0] },
  bass: { label: 'Mehr Bass', gains: [7, 4, 0, 0, 0] },
  hoehen: { label: 'Mehr Höhen', gains: [0, 0, 0, 4, 6] },
  stimme: { label: 'Stimme', gains: [-4, 0, 4, 4, 0] },
  pop: { label: 'Pop', gains: [-1, 2, 4, 2, -1] },
  rock: { label: 'Rock', gains: [5, 2, -1, 3, 5] },
  klassik: { label: 'Klassik', gains: [4, 2, -1, 2, 3] },
  elektro: { label: 'Elektronisch', gains: [6, 2, 0, 2, 5] },
  eigene: { label: 'Eigene', gains: null },
} as const;
export type EqPreset = keyof typeof EQ_PRESETS;

/** Werte in dB, leer = aus. Geprüft, weil Einstellungen auch aus einer Sicherung kommen. */
export function equalizerGains({ eqPreset, eqGains }: Pick<PlaybackSettings, 'eqPreset' | 'eqGains'>): number[] {
  const preset = Object.hasOwn(EQ_PRESETS, eqPreset) ? EQ_PRESETS[eqPreset] : EQ_PRESETS.aus;
  const gains: readonly unknown[] = preset.gains ?? (Array.isArray(eqGains) ? eqGains : []);
  const checked = EQ_BANDS.map((_, i) => (typeof gains[i] === 'number' ? Math.max(-EQ_MAX_DB, Math.min(EQ_MAX_DB, gains[i])) : 0));
  return checked.some((g) => g !== 0) ? checked : [];
}

let active = '[]';
/**
 * Equalizer auf den laufenden Ton legen. Nur während der Wiedergabe: Das Verbinden weckt den Mediendienst.
 * false = das Handy bietet keinen Equalizer.
 */
export async function applyEqualizer(): Promise<boolean> {
  const gains = equalizerGains(playbackSettings.get());
  if (!SystemModule || !TrackPlayer.isPlaying() || (gains.length === 0 && active === '[]')) return true;
  active = JSON.stringify(gains);
  return SystemModule.setEqualizer(gains).catch(() => false);
}
