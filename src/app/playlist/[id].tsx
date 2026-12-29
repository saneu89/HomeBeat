import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { DragList } from '@/components/ui/DragList';
import { PillButton } from '@/components/ui/PillButton';
import { canDownload, SaveOfflineButton } from '@/components/ui/DownloadButton';
import { OfflineLine } from '@/components/ui/OfflineStatus';
import { PlayAllButtons } from '@/components/ui/PlayAllButtons';
import { setPlaylistKeepOffline } from '@/database/downloadRepo';
import { DownloadService, useDownloadSummary } from '@/services/DownloadService';
import { ConfirmDialog, Sheet } from '@/components/ui/Sheet';
import { SongCard } from '@/components/ui/SongCard';
import { SortChips } from '@/components/ui/SortChips';
import { StateView } from '@/components/ui/StateView';
import {
  deletePlaylist,
  getPlaylist,
  getPlaylistEntries,
  removeFromPlaylist,
  renamePlaylist,
  setPlaylistOrder,
  type PlaylistEntry,
  type PlaylistSummary,
} from '@/database/playlistRepo';
import { ownPlaylistItem } from '@/database/recentRepo';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { retryImports } from '@/services/importMatcher';
import { playlistSheets, usePlaylistsVersion } from '@/services/playlistStore';
import { toast } from '@/services/toastStore';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';
import { formatDuration, pluralize } from '@/utils/format';
import { NAME_ORDERS, sortByName, type NameOrder } from '@/utils/sortName';
import { useReload } from '@/utils/useReload';

const ORDERS: { label: string; order: 'own' | NameOrder }[] = [{ label: 'Eigene Reihenfolge', order: 'own' }, ...NAME_ORDERS];

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; playlist: PlaylistSummary; entries: PlaylistEntry[] }
  | { kind: 'missing' }
  | { kind: 'error'; message: string };

/** Eigene Playlist: abspielen, Reihenfolge ziehen, Songs entfernen, umbenennen, löschen (mit Rückfrage). */
export default function PlaylistScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const { id: idParam, name: nameParam } = useLocalSearchParams<{ id: string; name?: string }>();
  const id = Number(idParam);
  const version = usePlaylistsVersion();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [order, setOrder] = useState<'own' | NameOrder>('own');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(() => {
    Promise.all([getPlaylist(id), getPlaylistEntries(id)])
      .then(([playlist, entries]) => setState(playlist ? { kind: 'ready', playlist, entries } : { kind: 'missing' }))
      .catch((e: unknown) => setState({ kind: 'error', message: errorText(e) }));
  }, [id]);

  // `version`: neu laden, wenn ein Song über „Zu Playlist hinzufügen“ dazukam.
  useReload(load, version);

  const title = state.kind === 'ready' ? state.playlist.name : (nameParam ?? 'Playlist');
  const offline = useDownloadSummary(state.kind === 'ready' ? state.entries.map((e) => e.item).filter(canDownload).map((i) => i.id) : []);

  if (state.kind !== 'ready') {
    return (
      <DetailScreen title={title}>
        <View style={styles.pad}>
          {state.kind === 'loading' ? (
            <StateView kind="loading" />
          ) : state.kind === 'missing' ? (
            <StateView kind="empty" icon="🎶" title="Playlist nicht gefunden" message="Sie wurde vermutlich gelöscht." />
          ) : (
            <StateView kind="error" message={state.message} onRetry={load} />
          )}
        </View>
      </DetailScreen>
    );
  }

  const { playlist } = state;
  const entries = order === 'own' ? state.entries : sortByName(state.entries, order, (e) => e.item.title, (e) => e.item.artist);
  const items = entries.map((e) => e.item);
  const context = ownPlaylistItem(playlist.id, playlist.name);
  const missing = items.filter((i) => i.unresolved).length;
  const searching = items.filter((i) => i.source === 'import').length - missing;

  const reorder = (next: PlaylistEntry[]) => {
    setState({ kind: 'ready', playlist, entries: next });
    setPlaylistOrder(next.map((e) => e.entryId)).catch((e: unknown) => {
      toast.show(`Reihenfolge konnte nicht gespeichert werden: ${errorText(e)}`, 4000);
      load();
    });
  };

  const remove = async (entry: PlaylistEntry) => {
    try {
      await removeFromPlaylist(entry.entryId);
      playlistSheets.changed();
      toast.show(`Aus „${playlist.name}“ entfernt`);
    } catch (e) {
      toast.show(`Entfernen fehlgeschlagen: ${errorText(e)}`, 4000);
    }
  };

  const saveName = async () => {
    if (!renaming?.trim()) return;
    try {
      await renamePlaylist(playlist.id, renaming);
      setRenaming(null);
      playlistSheets.changed();
      toast.show('✏️ Playlist umbenannt');
    } catch (e) {
      toast.show(`Umbenennen fehlgeschlagen: ${errorText(e)}`, 4000);
    }
  };

  const removePlaylist = async () => {
    setConfirmDelete(false);
    try {
      await deletePlaylist(playlist.id);
      playlistSheets.changed();
      router.back();
      toast.show(`🗑 Playlist „${playlist.name}“ gelöscht`);
    } catch (e) {
      toast.show(`Löschen fehlgeschlagen: ${errorText(e)}`, 4000);
    }
  };

  return (
    <DetailScreen title={playlist.name}>
      <DragList
        items={entries}
        keyOf={(e) => String(e.entryId)}
        labelOf={(e) => e.item.title}
        onReorder={reorder}
        header={
          <View style={styles.header}>
            <View style={styles.hero}>
              <Text style={styles.heroIcon}>{playlist.icon}</Text>
              <OfflineLine counts={{ total: offline.total, done: offline.done, saving: offline.pending }}>
                {`${pluralize(entries.length, 'Song', 'Songs')} • Eigene Playlist`}
              </OfflineLine>
            </View>
            <PlayAllButtons context={context} getItems={async () => items} disabled={entries.length === missing} />
            <SaveOfflineButton
              items={items}
              onSave={async () => {
                // Gemerkt: Songs, die später dazukommen, werden ebenfalls gespeichert.
                await setPlaylistKeepOffline(id, true);
                await DownloadService.add(items.filter(canDownload));
              }}
              onRemove={async () => {
                await setPlaylistKeepOffline(id, false);
                await DownloadService.remove(items.map((i) => i.id));
              }}
            />
            {entries.length > 1 ? <SortChips orders={ORDERS} value={order} onChange={setOrder} /> : null}
            <View style={styles.actions}>
              <PillButton label="✏️ Umbenennen" onPress={() => setRenaming(playlist.name)} style={styles.action} />
              <PillButton label="🗑 Löschen" variant="danger" onPress={() => setConfirmDelete(true)} style={styles.action} />
            </View>
            {searching > 0 ? (
              <Text style={styles.count}>
                {`Zu ${pluralize(searching, 'Song', 'Songs')} wird noch die passende Aufnahme gesucht. Abspielen geht schon.`}
              </Text>
            ) : null}
            {missing > 0 ? (
              <View style={styles.missing}>
                <Text style={[styles.count, styles.fill]}>{pluralize(missing, 'Song', 'Songs')} ohne Quelle</Text>
                <PillButton label="Erneut suchen" onPress={retryImports} style={styles.action} />
              </View>
            ) : null}
            {entries.length === 0 ? (
              <StateView
                kind="empty"
                icon="🎶"
                title="Noch keine Songs"
                message="Halte in der Suche oder in einer Liste einen Song gedrückt oder tippe im Player auf „Zu Playlist hinzufügen“."
              />
            ) : null}
          </View>
        }
        renderRow={(entry, handle) => (
          <SongCard
            item={entry.item}
            onPress={() => AudioPlayerService.playItems(items, items.indexOf(entry.item), undefined, context)}
            meta={
              <View style={styles.metaRow}>
                <Text style={styles.meta}>{formatDuration(entry.item.durationSec)}</Text>
                <Pressable
                  onPress={() => remove(entry)}
                  accessibilityRole="button"
                  accessibilityLabel={`${entry.item.title} aus der Playlist entfernen`}
                  hitSlop={8}
                  style={({ pressed }) => [styles.remove, pressed && styles.removePressed]}>
                  <Text style={styles.removeText}>✕</Text>
                </Pressable>
                {order === 'own' && entries.length > 1 ? handle : null}
              </View>
            }
          />
        )}
      />

      <Sheet visible={renaming !== null} title="Playlist umbenennen" onClose={() => setRenaming(null)}>
        <TextInput
          value={renaming ?? ''}
          onChangeText={setRenaming}
          placeholder="Neuer Name"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
          accessibilityLabel="Playlist-Name"
          autoFocus
          selectTextOnFocus
          returnKeyType="done"
          onSubmitEditing={saveName}
          maxLength={80}
        />
        <PillButton label="Speichern" variant="primary" onPress={saveName} disabled={!renaming?.trim()} style={styles.save} />
      </Sheet>

      <ConfirmDialog
        visible={confirmDelete}
        title="Playlist löschen?"
        message={`„${playlist.name}“ mit ${pluralize(entries.length, 'Song', 'Songs')} wird gelöscht. Die Songs selbst bleiben in Favoriten und Verlauf erhalten.`}
        okLabel="Löschen"
        onOk={removePlaylist}
        onCancel={() => setConfirmDelete(false)}
      />
    </DetailScreen>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  pad: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl },
  fill: { flex: 1 },
  header: { gap: spacing.lg, marginBottom: spacing.lg },
  missing: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  hero: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  heroIcon: { fontSize: 34 },
  count: { color: colors.textMuted, fontSize: fonts.size.caption },
  actions: { flexDirection: 'row', gap: spacing.md },
  action: { minHeight: 44, justifyContent: 'center' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  meta: { color: colors.textMuted, fontSize: fonts.size.caption },
  remove: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removePressed: { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder },
  removeText: { color: colors.textMuted, fontSize: fonts.size.caption },
  input: {
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md + 1,
    paddingVertical: 10,
    paddingHorizontal: spacing.lg,
    color: colors.text,
    fontSize: fonts.size.md,
    minHeight: 44,
  },
  save: { minHeight: 44, justifyContent: 'center' },
}));
