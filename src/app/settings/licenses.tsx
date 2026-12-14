import { SettingsPage, Group, Row } from '@/components/settings/SettingsKit';
import licenses from '@/config/licenses.json';

/** Open-Source-Lizenzen der direkten Abhängigkeiten; Liste erzeugt `npm run licenses` (läuft auch bei `npm install`). */
export default function LicensesScreen() {
  return (
    <SettingsPage title="Open-Source-Lizenzen">
      <Group>
        <Row desc="HomeBeat nutzt diese Bibliotheken. Ihre Lizenztexte liegen jeweils dem Paket bei." />
        {licenses.map((l) => (
          <Row key={l.name} label={l.name} value={l.license} desc={l.version ? `Version ${l.version}` : undefined} />
        ))}
      </Group>
    </SettingsPage>
  );
}
