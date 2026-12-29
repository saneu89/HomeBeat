import { requireOptionalNativeModule, type EventSubscription } from 'expo';

export type AppIcon = 'Standard' | 'Dunkel' | 'Bunt';

/** Lautstärke der Musik (Schritte von Android, 0 bis `max`) und das Gerät, über das sie klingt. */
export interface SoundState {
  volume: number;
  max: number;
  /** `name` leer beim Handy selbst und wenn Android keinen nennt. */
  output: { name: string; kind: 'phone' | 'bluetooth' | 'wired' | 'usb' | 'hdmi' | 'other' };
}

interface SystemModule {
  /** Fünf Werte in dB (60 Hz bis 14 kHz), leer = aus; false = auf diesem Handy oder gerade nicht möglich. */
  setEqualizer(gains: number[]): Promise<boolean>;
  /** Farben vom Handy („Material You“), null vor Android 12. */
  systemColors(): { accent: string; neutral: string } | null;
  appIcon(): AppIcon;
  setAppIcon(name: AppIcon): Promise<void>;
  /** Ordner der App auf der SD-Karte, null ohne Karte. */
  sdCard(): { uri: string; free: number } | null;
  /** Ab APK 0.7.1; fehlt in älteren. */
  sound?(): SoundState;
  setVolume?(value: number): Promise<void>;
  addListener(event: 'onSoundChange', listener: (e: SoundState) => void): EventSubscription;
}

/** Equalizer, Handyfarben, App-Symbol, SD-Karte; null, wo es das Modul nicht gibt (iOS, APK vor 0.6.0). */
export default requireOptionalNativeModule<SystemModule>('HomeBeatSystem');
