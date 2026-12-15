import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { DownloadService, useDownload, useDownloadSummary, type DownloadInfo } from '@/services/DownloadService';
import { canAddToPlaylist } from '@/services/playlistStore';
import { toast } from '@/services/toastStore';
import { fonts } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import type { UnifiedItem } from '@/types/UnifiedItem';

import { PillButton } from './PillButton';
import { ConfirmDialog } from './Sheet';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const run = (action: Promise<void>, failed: string) => action.catch((e: unknown) => toast.show(`${failed}: ${errorText(e)}`, 4000));

export const percent = (info: DownloadInfo) => (info.total ? Math.min(99, Math.floor((info.done / info.total) * 100)) : 0);

/** Kann der Eintrag heruntergeladen werden? (Keine Sender/Live-Streams, keine eigenen Dateien.) */
export const canDownload = (item: UnifiedItem) => canAddToPlaylist(item) && item.source !== 'local' && !item.unresolved;

/** Kreis-Symbol eines Downloads: ↓ · in Warteschlange · Prozent im Kreis · ✓ grün · ⚠. */
export function DownloadIcon({ info, size = 24 }: { info: DownloadInfo | undefined; size?: number }) {
  const { colors } = useTheme();
  const styles = useStyles();
  if (!info) return <Ionicons name="arrow-down-circle-outline" size={size} color={colors.textMuted} />;
  switch (info.status) {
    case 'done':
      return <Ionicons name="checkmark-circle" size={size} color={colors.success} />;
    case 'error':
      return <Ionicons name="alert-circle-outline" size={size} color={colors.danger} />;
    case 'downloading':
      return (
        <View style={[styles.ring, { width: size, height: size, borderRadius: size / 2 }]}>
          <Text style={[styles.ringText, { fontSize: size * 0.36 }]}>{percent(info)}</Text>
        </View>
      );
    default:
      return <Ionicons name="time-outline" size={size} color={colors.textMuted} />;
  }
}

/** Download-Schalter eines Songs (Vollbild-Player). Erneutes Tippen bietet „Download entfernen“. */
export function DownloadButton({ item, size = 26 }: { item: UnifiedItem; size?: number }) {
  const styles = useStyles();
  const info = useDownload(item.id);
  const [confirm, setConfirm] = useState(false);
  if (!canDownload(item)) return null;

  const press = () => {
    if (!info) run(DownloadService.add([item]), 'Download nicht möglich').then(() => toast.show('↓ Download gestartet'));
    else if (info.status === 'error') run(DownloadService.retry([item.id]), 'Download nicht möglich');
    else setConfirm(true);
  };
  const label = !info
    ? 'Herunterladen'
    : info.status === 'done'
      ? 'Heruntergeladen – Download entfernen'
      : info.status === 'error'
        ? 'Download fehlgeschlagen – erneut versuchen'
        : 'Download abbrechen';

  return (
    <>
      <Pressable onPress={press} accessibilityRole="button" accessibilityLabel={label} hitSlop={8} style={styles.button}>
        <DownloadIcon info={info} size={size} />
      </Pressable>
      <ConfirmDialog
        visible={confirm}
        title={info?.status === 'done' ? 'Download entfernen?' : 'Download abbrechen?'}
        message={`„${item.title}“ ist danach nicht mehr ohne Internet hörbar.`}
        okLabel={info?.status === 'done' ? 'Entfernen' : 'Abbrechen'}
        onCancel={() => setConfirm(false)}
        onOk={() => {
          setConfirm(false);
          run(DownloadService.remove([item.id]), 'Entfernen fehlgeschlagen');
        }}
      />
    </>
  );
}

/**
 * „Offline speichern“ für eine ganze Liste (Album, Playlist, Favoriten …). Sind alle geladen, bietet
 * erneutes Tippen „Downloads entfernen“. `onSave`/`onRemove` ersetzen das Standardverhalten (Playlist: merken).
 */
export function SaveOfflineButton({
  items,
  onSave,
  onRemove,
}: {
  items: UnifiedItem[];
  onSave?: () => Promise<void>;
  onRemove?: () => Promise<void>;
}) {
  const songs = items.filter(canDownload);
  const ids = songs.map((s) => s.id);
  const { done, pending, total } = useDownloadSummary(ids);
  const [confirm, setConfirm] = useState(false);
  if (total === 0) return null;

  const complete = done === total;
  const label = complete
    ? '✓ Offline gespeichert'
    : pending > 0
      ? `↓ Wird gespeichert … ${done}/${total}`
      : done > 0
        ? `↓ Offline speichern (${done}/${total})`
        : '↓ Offline speichern';

  const save = () =>
    run(
      (onSave ? onSave() : DownloadService.add(songs)).then(() => toast.show(`↓ ${total - done} ${total - done === 1 ? 'Song wird' : 'Songs werden'} gespeichert`)),
      'Offline speichern fehlgeschlagen',
    );

  return (
    <>
      <PillButton label={label} onPress={() => (complete || pending > 0 ? setConfirm(true) : save())} />
      <ConfirmDialog
        visible={confirm}
        title={complete ? 'Downloads entfernen?' : 'Offline speichern abbrechen?'}
        message={`Die ${total === 1 ? 'Datei' : `${done + pending} Dateien`} dieser Liste werden gelöscht. Die Songs bleiben in der Liste.`}
        okLabel="Entfernen"
        onCancel={() => setConfirm(false)}
        onOk={() => {
          setConfirm(false);
          run(onRemove ? onRemove() : DownloadService.remove(ids), 'Entfernen fehlgeschlagen');
        }}
      />
    </>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  button: { padding: 2 },
  ring: { borderWidth: 2, borderColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  ringText: { color: colors.text, fontWeight: fonts.weight.semibold },
}));
