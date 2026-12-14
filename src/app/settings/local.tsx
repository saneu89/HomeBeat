import { ActionRow, Group, Row, SettingsPage } from '@/components/settings/SettingsKit';
import { localMusicAvailable, useLocalMusic } from '@/services/localMusic';
import { pluralize } from '@/utils/format';

/** Lokale Musik: wie bisher die Seite „Auf diesem Handy“ (Optionen wie Ordner ausschließen folgen mit Phase 6). */
export default function LocalSettingsScreen() {
  const tracks = useLocalMusic();
  return (
    <SettingsPage title="Lokale Musik">
      <Group>
        {localMusicAvailable ? (
          <>
            <Row
              label="Musik auf diesem Handy"
              value={tracks ? pluralize(tracks.length, 'Song', 'Songs') : 'nicht eingelesen'}
              desc="Musikdateien ab 30 Sekunden Länge. Liegt ein gesuchter Song als Datei vor, spielt HomeBeat die Datei."
            />
            <ActionRow label="Auf diesem Handy öffnen" desc="Berechtigung erteilen, neu einlesen" href="/local" />
          </>
        ) : (
          <Row desc="Auf diesem Gerät kann HomeBeat keine Musikdateien lesen." />
        )}
      </Group>
    </SettingsPage>
  );
}
