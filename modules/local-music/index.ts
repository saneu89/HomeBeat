import { requireOptionalNativeModule, type EventSubscription } from 'expo';

export interface LocalFile {
  /** content://-Adresse, direkt abspielbar. */
  uri: string;
  title: string | null;
  artist: string | null;
  album: string | null;
  artworkUrl: string;
  /** 0 = unbekannt. */
  durationMs: number;
  /** Titelnummer im Album, bei mehreren CDs 1001, 2001 …; 0 = unbekannt. */
  trackNo: number;
  fileName: string;
  /** z. B. „Music/ABBA/“. */
  folder: string;
}

interface LocalMusicModule {
  getMusic(): Promise<LocalFile[]>;
  addListener(event: 'onCallChange', listener: (e: { inCall: boolean }) => void): EventSubscription;
}

/**
 * Musikdateien aus Androids Mediathek und Anruf-Erkennung (`onCallChange`: Klingeln oder Telefonat, auch Internet-Anrufe);
 * null, wo es das Modul nicht gibt (iOS, ältere APK).
 */
export default requireOptionalNativeModule<LocalMusicModule>('LocalMusic');
