import { useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';

import { DeviceSheet, useConnectedDevice } from '@/components/player/DeviceButton';
import { ActionRow, Group, Row, SettingsPage, SwitchRow } from '@/components/settings/SettingsKit';
import { playbackSettings, usePlaybackSettings } from '@/services/playbackSettings';
import { toast } from '@/services/toastStore';
import { errorText } from '@/utils/errorText';

/** Ab Android 12 meldet das System Bluetooth-Verbindungen nur mit der Berechtigung „Geräte in der Nähe“. */
async function bluetoothAllowed(): Promise<boolean> {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 31) return true;
  const answer = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT);
  if (answer === 'granted') return true;
  toast.show(
    answer === 'never_ask_again'
      ? 'Erlaube „Geräte in der Nähe“ in den Android-Einstellungen bei HomeBeat.'
      : 'Ohne die Berechtigung „Geräte in der Nähe“ merkt HomeBeat die Verbindung nicht.',
    4000,
  );
  return false;
}

/** Auto & Geräte (Plan v9.0, A4): Bluetooth, Lautsprecher & TV, Android Auto. */
export default function DeviceSettingsScreen() {
  const { bluetoothResume } = usePlaybackSettings();
  const device = useConnectedDevice();
  const [open, setOpen] = useState(false);

  const setResume = async (on: boolean) => {
    if (on && !(await bluetoothAllowed())) return;
    await playbackSettings.set({ bluetoothResume: on });
  };

  return (
    <SettingsPage title="Auto & Geräte">
      <Group title="Bluetooth">
        <SwitchRow
          label="Bei Verbindung weiterspielen"
          desc="Verbindet sich das Auto oder der Kopfhörer, läuft die Musik dort weiter, wo du aufgehört hast. Klappt, solange HomeBeat noch im Hintergrund geöffnet ist."
          value={bluetoothResume}
          onChange={(on) => void setResume(on).catch((e: unknown) => toast.show(`Speichern fehlgeschlagen: ${errorText(e)}`, 4000))}
        />
      </Group>
      <Group title="Lautsprecher & TV">
        <ActionRow label="Gerät wählen" desc={device ? `Verbunden mit ${device}` : 'Chromecast- und DLNA-Geräte im selben WLAN'} onPress={() => setOpen(true)} />
      </Group>
      <Group title="Android Auto">
        <Row desc="Oben im Auto gibt es vier Reiter: Start (Kürzlich gehört, Weiterhören, Mixe), Bibliothek, Radio und Suchen. Unter „Suchen“ stehen deine letzten Suchen vom Handy, erkannte Songs und deine Künstler von A bis Z. Eine Suche direkt im Auto gibt es noch nicht." />
        <Row
          label="Einmal einrichten"
          desc={
            'Android Auto zeigt direkt installierte Apps erst nach einer Freigabe:\n' +
            '1. Android-Einstellungen öffnen und nach „Android Auto“ suchen.\n' +
            '2. Ganz unten mehrmals auf „Version“ tippen, bis der Entwicklermodus angeboten wird, und zustimmen.\n' +
            '3. Oben rechts auf ⋮ und „Entwicklereinstellungen“ tippen, dort „Unbekannte Quellen“ einschalten.\n' +
            '4. Handy neu mit dem Auto verbinden. Fehlt HomeBeat weiter, unter „Launcher anpassen“ einschalten.'
          }
        />
        <Row desc="Öffne HomeBeat am besten vor der Fahrt kurz auf dem Handy. Sonst spielen manche Songs im Auto nicht, Downloads und Radio aber schon." />
      </Group>
      <DeviceSheet visible={open} onClose={() => setOpen(false)} />
    </SettingsPage>
  );
}
