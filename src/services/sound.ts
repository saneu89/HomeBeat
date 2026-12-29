import { useEffect, useState } from 'react';

import SystemModule, { type SoundState } from '../../modules/system/index';

/** Lautstärke und Ausgabegerät des Handys (v9.3, Block 6); fehlt das Modul (iOS, APK vor 0.7.1), ist es aus. */
export const soundAvailable = (): boolean => !!SystemModule?.sound;

/** Wie das Fenster „Wiedergabe auf“ das Gerät nennt, z. B. „MEGABOOM 3 (Bluetooth)“; null = das Handy selbst. */
export function outputLabel(output: SoundState['output']): string | null {
  const name = output.name.trim();
  switch (output.kind) {
    case 'phone':
      return null;
    case 'bluetooth':
      return `${name || 'Bluetooth-Gerät'} (Bluetooth)`;
    case 'wired':
      return name && !/^(headset|headphones?)$/i.test(name) ? `${name} (Kabel)` : 'Kopfhörer mit Kabel';
    case 'usb':
      return `${name || 'USB-Gerät'} (USB)`;
    case 'hdmi':
      return `${name || 'Fernseher'} (HDMI)`;
    default:
      return name || 'Anderes Gerät';
  }
}

/** Folgt den Lautstärketasten und dem Verbinden/Trennen von Geräten, solange `active`. */
export function useSound(active: boolean): SoundState | null {
  const [state, setState] = useState<SoundState | null>(null);
  useEffect(() => {
    if (!active || !SystemModule?.sound) return;
    setState(SystemModule.sound());
    const sub = SystemModule.addListener('onSoundChange', setState);
    return () => sub.remove();
  }, [active]);
  return active ? state : null;
}

export async function setVolume(value: number): Promise<void> {
  await SystemModule?.setVolume?.(Math.round(value));
}
