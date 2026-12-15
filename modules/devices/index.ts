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
  addListener(event: 'onCastChange', listener: (state: CastState) => void): EventSubscription;
  addListener(event: 'onBluetoothConnected', listener: () => void): EventSubscription;
}

/** Cast-Geräte, Tonausgabe, Bluetooth und Arbeit im Hintergrund; null, wo es das Modul nicht gibt (iOS, APK vor 0.5.0). */
export default requireOptionalNativeModule<DevicesModule>('Devices');
