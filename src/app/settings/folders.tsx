import { FlatList } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { Group, SwitchRow } from '@/components/settings/SettingsKit';
import { StateView } from '@/components/ui/StateView';
import { setLocalSettings, useAllLocalFiles, useLocalSettings } from '@/services/localMusic';
import { toast } from '@/services/toastStore';
import { spacing } from '@/theme/theme';
import { errorText } from '@/utils/errorText';
import { pluralize } from '@/utils/format';
import { sortByName } from '@/utils/sortName';

/** Einstellungen → Lokale Musik → Ordner: ausgeschaltete Ordner fehlen in Listen und Suche. */
export default function FoldersScreen() {
  const files = useAllLocalFiles();
  const { excluded } = useLocalSettings();

  const counts = new Map<string, number>(excluded.map((f) => [f, 0]));
  for (const f of files ?? []) counts.set(f.folder, (counts.get(f.folder) ?? 0) + 1);
  const folders = sortByName([...counts], 'name', ([folder]) => folder);

  const show = (folder: string, on: boolean) =>
    setLocalSettings({ excluded: on ? excluded.filter((f) => f !== folder) : [...excluded, folder] }).catch((e: unknown) =>
      toast.show(`Speichern fehlgeschlagen: ${errorText(e)}`, 4000),
    );

  return (
    <DetailScreen title="Ordner">
      <FlatList
        data={folders}
        keyExtractor={([folder]) => folder}
        contentContainerStyle={{ paddingHorizontal: spacing.screen, paddingVertical: spacing.xl, gap: spacing.md }}
        ListEmptyComponent={<StateView kind="empty" icon="📁" title="Keine Ordner mit Musik gefunden" />}
        renderItem={({ item: [folder, count] }) => (
          <Group>
            <SwitchRow
              label={folder.replace(/\/$/, '') || 'Hauptordner'}
              desc={pluralize(count, 'Datei', 'Dateien')}
              value={!excluded.includes(folder)}
              onChange={(on) => show(folder, on)}
            />
          </Group>
        )}
      />
    </DetailScreen>
  );
}
