import { requireOptionalNativeModule } from 'expo';

export type AppIcon = 'Standard' | 'Dunkel' | 'Bunt';

interface SystemModule {
  /** Fünf Werte in dB (60 Hz bis 14 kHz), leer = aus; false = auf diesem Handy oder gerade nicht möglich. */
  setEqualizer(gains: number[]): Promise<boolean>;
  /** Farben vom Handy („Material You“), null vor Android 12. */
  systemColors(): { accent: string; neutral: string } | null;
  appIcon(): AppIcon;
  setAppIcon(name: AppIcon): Promise<void>;
  /** Ordner der App auf der SD-Karte, null ohne Karte. */
  sdCard(): { uri: string; free: number } | null;
}

/** Equalizer, Handyfarben, App-Symbol, SD-Karte; null, wo es das Modul nicht gibt (iOS, APK vor 0.6.0). */
export default requireOptionalNativeModule<SystemModule>('HomeBeatSystem');
