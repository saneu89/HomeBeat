import Ionicons from '@expo/vector-icons/Ionicons';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip } from '@/components/ui/Chip';
import { PillButton } from '@/components/ui/PillButton';
import { ConfirmDialog } from '@/components/ui/Sheet';
import { pickBackup, restoreBackup, saveBackup, type Backup } from '@/services/BackupService';
import { DownloadService, useDownloadSettings, type DownloadSettings } from '@/services/DownloadService';
import { testSources, versionLines } from '@/services/DiagnosticsService';
import { refreshRemoteConfig } from '@/services/RemoteConfigService';
import { toast } from '@/services/toastStore';
import { checkForUpdateNow } from '@/services/UpdateService';
import { colors, fonts, radius, sizes, spacing } from '@/theme/theme';
import { SOURCE_NAMES } from '@/types/UnifiedItem';
import { formatBytes, pluralize } from '@/utils/format';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Einstellungen (Zahnrad oben rechts). Bisher „Bibliothek sichern“ und
 * „Über HomeBeat“. Alle Optionen aus Abschnitt 6 folgen in Phase 6 – mit echter Wirkung.
 */
export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const version = Constants.expoConfig?.version ?? '–';
  const [report, setReport] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [info, setInfo] = useState(versionLines);
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const checkUpdates = async () => {
    setChecking(true);
    setUpdateMsg(null);
    try {
      const [msg] = await Promise.all([checkForUpdateNow(), refreshRemoteConfig()]);
      setUpdateMsg(msg);
    } catch (e) {
      setUpdateMsg(`Suche nach Updates fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setInfo(versionLines());
      setChecking(false);
    }
  };

  const runTest = async () => {
    setTesting(true);
    try {
      setReport(await testSources());
    } catch (e) {
      setReport(`Quellentest fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setTesting(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={[styles.head, { paddingTop: insets.top + spacing.lg }]}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Zurück"
          hitSlop={8}
          style={({ pressed }) => [styles.iconButton, pressed && styles.iconButtonPressed]}>
          <Ionicons name="chevron-back" size={sizes.icon} color={colors.textMuted} />
        </Pressable>
        <Text style={styles.headTitle} accessibilityRole="header">
          Einstellungen
        </Text>
      </View>

      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + spacing.xxxl }]}>
        <DownloadGroup />
        <BackupGroup />
        <View>
          <Text style={styles.groupTitle}>Über HomeBeat</Text>
          <View style={styles.group}>
            <View style={styles.row}>
              <View style={styles.rowLine}>
                <Text style={styles.rowLabel}>Musikquellen</Text>
                <Text style={styles.rowValue}>alle aktiv</Text>
              </View>
              <Text style={styles.rowDesc}>Werden bei jeder Suche automatisch gemeinsam durchsucht.</Text>
              <View style={styles.sourceList}>
                {SOURCE_NAMES.map((s) => (
                  <Text key={s.id} style={styles.sourceChip}>
                    {s.name}
                  </Text>
                ))}
              </View>
            </View>
            <View style={[styles.row, styles.rowBorder]}>
              <View style={styles.rowLine}>
                <Text style={styles.rowLabel}>Version</Text>
                <Text style={styles.rowValue}>{version}</Text>
              </View>
              <Text style={styles.report} selectable>
                {info.join('\n')}
              </Text>
              <View style={styles.buttonRow}>
                <PillButton label={checking ? 'Suche …' : 'Jetzt nach Updates suchen'} onPress={checkUpdates} disabled={checking} />
              </View>
              {updateMsg && <Text style={styles.rowDesc}>{updateMsg}</Text>}
            </View>
            <View style={[styles.row, styles.rowBorder]}>
              <Text style={styles.rowLabel}>Diagnose</Text>
              <Text style={styles.rowDesc}>
                Sucht bei jeder Quelle einen bekannten Song und probiert jeden Abrufweg einzeln (bei YouTube jeden Client-Typ).
              </Text>
              <View style={styles.buttonRow}>
                <PillButton label={testing ? 'Teste Quellen …' : 'Quellen testen'} onPress={runTest} disabled={testing} />
                {/* Android-Teilen-Menü bietet „Kopieren“; expo-clipboard bräuchte einen neuen Development Build. */}
                <PillButton label="Bericht kopieren" onPress={() => report && Share.share({ message: report })} disabled={!report || testing} />
              </View>
              {report && (
                <Text style={styles.report} selectable>
                  {report}
                </Text>
              )}
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

function BackupGroup() {
  const [busy, setBusy] = useState(false);
  const [backup, setBackup] = useState<Backup | null>(null);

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
      toast.show(
        `✅ Ergänzt: ${[pluralize(c.playlists, 'Playlist', 'Playlists'), pluralize(c.songs, 'Playlist-Song', 'Playlist-Songs'), pluralize(c.favorites, 'Favorit', 'Favoriten'), `${c.stations} Lieblingssender`].join(', ')}`,
        5000,
      );
    });
  };

  const date = backup?.createdAt ? new Date(backup.createdAt) : null;
  return (
    <View>
      <Text style={styles.groupTitle}>Bibliothek sichern</Text>
      <View style={styles.group}>
        <View style={styles.row}>
          <Text style={styles.rowDesc}>
            Deine Playlists, Favoriten und Lieblingssender liegen nur auf diesem Handy. Sichere sie als Datei, damit sie bei einem
            neuen Handy nicht verloren gehen. Wähle dafür einen Ordner, z. B. „Dokumente“.
          </Text>
        </View>
        <ActionRow label="Bibliothek sichern" onPress={save} disabled={busy} />
        <ActionRow
          label="Aus Sicherung wiederherstellen"
          onPress={() => run('Datei konnte nicht gelesen werden', async () => setBackup(await pickBackup()))}
          disabled={busy}
        />
        <ActionRow label="Playlist importieren" onPress={() => router.push('/import')} disabled={busy} />
      </View>
      <ConfirmDialog
        visible={backup !== null}
        title="Sicherung wiederherstellen?"
        message={
          backup
            ? `Sicherung${date && !Number.isNaN(date.getTime()) ? ` vom ${date.toLocaleDateString('de-DE')}` : ''}: ${pluralize(backup.playlists.length, 'Playlist', 'Playlists')}, ${pluralize(backup.favorites.length, 'Favorit', 'Favoriten')}, ${backup.stations.length} Lieblingssender. Sie werden ergänzt, was schon auf dem Handy ist, bleibt erhalten.`
            : ''
        }
        okLabel="Wiederherstellen"
        onOk={() => backup && restore(backup)}
        onCancel={() => setBackup(null)}
      />
    </View>
  );
}

const SPEEDS: { label: string; value: DownloadSettings['speedMBs'] }[] = [
  { label: 'Unbegrenzt', value: 0 },
  { label: '5 MB/s', value: 5 },
  { label: '2 MB/s', value: 2 },
  { label: '1 MB/s', value: 1 },
];
const LIMITS: { label: string; value: DownloadSettings['limitGB'] }[] = [
  { label: '2 GB', value: 2 },
  { label: '5 GB', value: 5 },
  { label: '10 GB', value: 10 },
  { label: '20 GB', value: 20 },
  { label: 'Unbegrenzt', value: 0 },
];
const QUALITIES: { label: string; value: DownloadSettings['quality'] }[] = [
  { label: 'Normal', value: 'normal' },
  { label: 'Hoch', value: 'high' },
  { label: 'Beste', value: 'best' },
];

/** Downloads (Phase 5): wirkt sofort auf die Warteschlange. */
function DownloadGroup() {
  const settings = useDownloadSettings();
  const set = (patch: Partial<DownloadSettings>) =>
    DownloadService.setSettings({ ...settings, ...patch }).catch((e: unknown) => toast.show(`Speichern fehlgeschlagen: ${errorText(e)}`, 4000));

  return (
    <View>
      <Text style={styles.groupTitle}>Downloads</Text>
      <View style={styles.group}>
        <View style={[styles.row, styles.rowLine]}>
          <View style={styles.fill}>
            <Text style={styles.rowLabel}>Nur über WLAN herunterladen</Text>
            <Text style={styles.rowDesc}>Bei Mobilfunk pausieren, im WLAN automatisch weiter.</Text>
          </View>
          <Switch
            value={settings.wifiOnly}
            onValueChange={(wifiOnly) => set({ wifiOnly })}
            trackColor={{ true: colors.accent, false: colors.border }}
            thumbColor={colors.text}
            accessibilityLabel="Nur über WLAN herunterladen"
          />
        </View>
        <ChoiceRow label="Download-Qualität" options={QUALITIES} value={settings.quality} onChange={(quality) => set({ quality })} />
        <ChoiceRow label="Download-Geschwindigkeit" options={SPEEDS} value={settings.speedMBs} onChange={(speedMBs) => set({ speedMBs })} />
        <ChoiceRow
          label="Gleichzeitige Downloads"
          options={[1, 2, 3, 4, 5].map((n) => ({ label: String(n), value: n }))}
          value={settings.parallel}
          onChange={(parallel) => set({ parallel })}
        />
        <ChoiceRow label="Speicher-Obergrenze" options={LIMITS} value={settings.limitGB} onChange={(limitGB) => set({ limitGB })} />
        <View style={[styles.row, styles.rowBorder]}>
          <Text style={styles.rowDesc}>
            Downloads: {formatBytes(DownloadService.usedBytes())} • frei auf dem Handy: {formatBytes(DownloadService.freeBytes())}. Die
            tatsächliche Qualität hängt von der Quelle ab.
          </Text>
        </View>
        <ActionRow label="Offline-Downloads verwalten" onPress={() => router.push('/downloads')} />
      </View>
    </View>
  );
}

function ChoiceRow<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { label: string; value: T }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View style={[styles.row, styles.rowBorder]}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.buttonRow}>
        {options.map((o) => (
          <Chip key={String(o.value)} label={o.label} active={o.value === value} onPress={() => onChange(o.value)} />
        ))}
      </View>
    </View>
  );
}

function ActionRow({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [styles.row, styles.rowBorder, pressed && styles.rowPressed, disabled && styles.rowDisabled]}>
      <Text style={styles.rowLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    paddingHorizontal: spacing.screen,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headTitle: { color: colors.text, fontSize: fonts.size.xl, fontWeight: fonts.weight.heavy },
  iconButton: {
    width: sizes.iconButton,
    height: sizes.iconButton,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButtonPressed: { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder },
  body: { paddingHorizontal: spacing.screen, paddingTop: 14, gap: spacing.xxl },
  groupTitle: {
    fontSize: fonts.size.sm,
    fontWeight: fonts.weight.bold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.accentTextSoft,
    marginBottom: spacing.sm + 2,
  },
  group: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg + 1, overflow: 'hidden' },
  row: { paddingVertical: spacing.lg, paddingHorizontal: 14, gap: spacing.md },
  rowPressed: { backgroundColor: colors.cardPressed },
  rowDisabled: { opacity: 0.45 },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  fill: { flex: 1, gap: 2 },
  rowLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.lg },
  rowLabel: { color: colors.text, fontSize: fonts.size.md, fontWeight: fonts.weight.semibold },
  rowValue: { color: colors.accentTextSoft, fontSize: fonts.size.caption, fontWeight: fonts.weight.bold },
  rowDesc: { color: colors.textMuted, fontSize: 11.5, lineHeight: 16 },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  report: { color: colors.textMuted, fontSize: fonts.size.sm, lineHeight: 15 },
  sourceList: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  sourceChip: {
    fontSize: fonts.size.sm,
    color: colors.text,
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingVertical: 3,
    paddingHorizontal: spacing.md,
    overflow: 'hidden',
  },
});
