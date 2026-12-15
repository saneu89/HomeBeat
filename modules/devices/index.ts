import { requireOptionalNativeModule, type EventSubscription } from 'expo';

export interface CastState {
  /** false = Handy ohne Google-Dienste. */
  available: boolean;
  state: 'none' | 'connecting' | 'connected';
  /** Name des (gleich) verbundenen Geräts. */
  device: string | null;
  devices: { id: string; name: string; description: string | null }[];
}

interface DevicesModule {
  beginWork(id: number): Promise<void>;
  endAllWork(): Promise<void>;
  showOutputSwitcher(): Promise<boolean>;
  searchCast(on: boolean): Promise<void>;
  connectCast(id: string): Promise<boolean>;
  disconnectCast(): Promise<void>;
  searchDlna(on: boolean): Promise<void>;
  startMediaServer(deviceHost: string): Promise<void>;
  /** Meldet einen Song beim Webserver an; liefert die Adresse für das Gerät. */
  serveMedia(uri: string, headers: Record<string, string>, mime: string, extension: string): Promise<string>;
  stopMediaServer(): Promise<void>;
  addListener(event: 'onDlnaFound', listener: (e: { location: string }) => void): EventSubscription;
  addListener(event: 'onDlnaTick', listener: () => void): EventSubscription;
  addListener(event: 'onCastChange', listener: (state: CastState) => void): EventSubscription;
  addListener(event: 'onBluetoothConnected', listener: () => void): EventSubscription;
}

/** Cast- und DLNA-Geräte (DLNA ab APK 0.6.0), Tonausgabe, Bluetooth, Arbeit im Hintergrund; null, wo es das Modul nicht gibt (iOS, APK vor 0.5.0). */
export default requireOptionalNativeModule<DevicesModule>('Devices');
