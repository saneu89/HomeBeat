import { useEffect, useState } from 'react';

import { ActionRow, ChoiceRow, Group, Row, SettingsPage } from '@/components/settings/SettingsKit';
import { DEFAULT_KEEP_DAYS, getKeepDays, KEEP_CHOICES, setKeepDays, type KeepDays } from '@/database/recognizedRepo';
import { ConfirmDialog } from '@/components/ui/Sheet';
import { pickBackup, restoreBackup, saveBackup, type Backup } from '@/services/BackupService';
import { toast } from '@/services/toastStore';
import { useThemeSettings } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';
import { pluralize } from '@/utils/format';

/** Bibliothek: Playlists importieren, sichern, wiederherstellen (Phase 4). */
export default function LibrarySettingsScreen() {
  const { reload: reloadTheme } = useThemeSettings();
  const [busy, setBusy] = useState(false);
  const [backup, setBackup] = useState<Backup | null>(null);
  const [keep, setKeep] = useState<KeepDays>(DEFAULT_KEEP_DAYS);
  useEffect(() => {
    getKeepDays().then(setKeep, () => undefined);
  }, []);
  const changeKeep = (days: KeepDays) => {
    setKeep(days);
    setKeepDays(days).catch((e: unknown) => toast.show(errorText(e), 4000));
  };

  const run = async (failed: string, action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      toast.show(`${failed}: ${errorText(e)}`, 5000);
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    run('Sicherung fehlgeschlagen', async () => {
      if (await saveBackup()) toast.show('💾 Sicherung gespeichert. Kopiere sie am besten auch auf den PC oder in einen Online-Speicher.', 5000);
    });

  const restore = (chosen: Backup) => {
    setBackup(null);
    return run('Wiederherstellen fehlgeschlagen', async () => {
      const c = await restoreBackup(chosen);
      reloadTheme(); // Die Akzentfarbe gehört zur Sicherung.
      toast.show(
        `✅ Ergänzt: ${[pluralize(c.playlists, 'Playlist', 'Playlists'), pluralize(c.songs, 'Playlist-Song', 'Playlist-Songs'), pluralize(c.favorites, 'Favorit', 'Favoriten'), `${c.stations} Lieblingssender`, `${c.artists} Lieblingskünstler`, pluralize(c.recognized, 'erkannter Song', 'erkannte Songs')].join(', ')}`,
        5000,
      );
    });
  };

  const date = backup?.createdAt ? new Date(backup.createdAt) : null;
  return (
    <SettingsPage title="Bibliothek">
      <Group title="Importieren">
        <ActionRow label="Playlist importieren" desc="Spotify-Datenexport oder CSV-Datei" href="/import" disabled={busy} />
      </Group>
      <Group title="Songerkennung">
        <ActionRow label="Erkannte Songs" desc="Alle noch gespeicherten Songs aus der Songerkennung, neueste zuerst" href="/recognized?all=1" />
        <ChoiceRow
          label="Endgültig löschen nach"
          options={KEEP_CHOICES.map((d) => ({ label: d ? `${d} Tagen` : 'Nie', value: d }))}
          value={keep}
          onChange={changeKeep}
        />
        <Row desc="In der Bibliothek stehen nur Songs der letzten 24 Stunden. Favoriten und Playlists behalten ihre Songs immer." />
      </Group>
      <Group title="Sichern">
        <Row
          desc={
            'Deine Playlists, Favoriten, Lieblingskünstler und Lieblingssender liegen nur auf diesem Handy. Sichere sie als Datei, damit sie bei einem ' +
            'neuen Handy nicht verloren gehen. Wähle dafür einen Ordner, z. B. „Dokumente“.'
          }
        />
        <ActionRow label="Bibliothek sichern" onPress={save} disabled={busy} />
        <ActionRow
          label="Aus Sicherung wiederherstellen"
          onPress={() => run('Datei konnte nicht gelesen werden', async () => setBackup(await pickBackup()))}
          disabled={busy}
        />
      </Group>
      <ConfirmDialog
        visible={backup !== null}
        title="Sicherung wiederherstellen?"
        message={
          backup
            ? `Sicherung${date && !Number.isNaN(date.getTime()) ? ` vom ${date.toLocaleDateString('de-DE')}` : ''}: ${pluralize(backup.playlists.length, 'Playlist', 'Playlists')}, ${pluralize(backup.favorites.length, 'Favorit', 'Favoriten')}, ${backup.stations.length} Lieblingssender, ${backup.artists.length} Lieblingskünstler. Sie werden ergänzt, was schon auf dem Handy ist, bleibt erhalten.`
            : ''
        }
        okLabel="Wiederherstellen"
        onOk={() => backup && restore(backup)}
        onCancel={() => setBackup(null)}
      />
    </SettingsPage>
  );
}
