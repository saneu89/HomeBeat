import { SettingsPage } from '@/components/settings/SettingsKit';
import { ChangelogList } from '@/components/WhatsNew';
import { CHANGELOG } from '@/config/changelog';

/** Alle Einträge aus src/config/changelog.ts, neueste zuerst. */
export default function ChangelogScreen() {
  return (
    <SettingsPage title="Änderungsverlauf">
      <ChangelogList entries={CHANGELOG} />
    </SettingsPage>
  );
}
