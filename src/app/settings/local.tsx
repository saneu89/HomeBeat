import { useState } from 'react';

import { ActionRow, ChoiceRow, Group, Row, SettingsPage, SwitchRow } from '@/components/settings/SettingsKit';
import { localMusicAvailable, requestLocalMusic, scanLocalMusic, setLocalSettings, useLocalMusic, useLocalSettings } from '@/services/localMusic';
import { toast } from '@/services/toastStore';
import { errorText } from '@/utils/errorText';
import { pluralize } from '@/utils/format';

const MIN_LENGTHS = [
  { label: 'Alle', value: 0 },
  { label: '30 Sek.', value: 30 },
  { label: '1 Min', value: 60 },
  { label: '2 Min', value: 120 },
];

/** Lokale Musik: einbeziehen, Mindestlänge, Ordner ausschließen, neu einlesen. Wirkt sofort auf Suche, Listen und Wiedergabe. */
export default function LocalSettingsScreen() {
  const tracks = useLocalMusic();
  const settings = useLocalSettings();
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      toast.show(errorText(e), 4000);
    }
    setBusy(false);
  };

  const toggle = (on: boolean) =>
    run(async () => {
      if (!on) return setLocalSettings({ enabled: false });
      const result = await requestLocalMusic();
      if (result === 'blocked') toast.show('Erlaube HomeBeat in den Android-Einstellungen den Zugriff auf Musik und Audio.', 5000);
      else if (result === 'denied') toast.show('Ohne Zugriff kann HomeBeat deine Musikdateien nicht anzeigen.');
    });

  const rescan = () =>
    run(async () => {
      const error = await scanLocalMusic();
      toast.show(error ? `Einlesen fehlgeschlagen: ${error}` : 'Musikdateien neu eingelesen.');
    });

  if (!localMusicAvailable) {
    return (
      <SettingsPage title="Lokale Musik">
        <Group>
          <Row desc="Auf diesem Gerät kann HomeBeat keine Musikdateien lesen." />
        </Group>
      </SettingsPage>
    );
  }
  return (
    <SettingsPage title="Lokale Musik">
      <Group>
        <SwitchRow
          label="Musik auf diesem Handy einbeziehen"
          desc="Deine Musikdateien erscheinen in Suche und Bibliothek. Liegt ein Song als Datei vor, spielt HomeBeat die Datei."
          value={tracks !== null}
          onChange={toggle}
        />
        {tracks ? (
          <>
            <ChoiceRow label="Mindestlänge" options={MIN_LENGTHS} value={settings.minSec} onChange={(minSec) => void run(() => setLocalSettings({ minSec }))} />
            <ActionRow
              label="Ordner auswählen"
              desc={settings.excluded.length > 0 ? `${pluralize(settings.excluded.length, 'Ordner', 'Ordner')} ausgeblendet` : 'Zum Beispiel Sprachnachrichten oder Klingeltöne ausblenden'}
              href="/settings/folders"
            />
          </>
        ) : null}
      </Group>
      {tracks ? (
        <Group>
          <Row label="Gefunden" value={pluralize(tracks.length, 'Song', 'Songs')} />
          <ActionRow label="Auf diesem Handy öffnen" href="/local" />
          <ActionRow label={busy ? 'Wird eingelesen …' : 'Jetzt neu einlesen'} disabled={busy} onPress={rescan} />
        </Group>
      ) : null}
    </SettingsPage>
  );
}
