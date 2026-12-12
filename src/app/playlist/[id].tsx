import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { PillButton } from '@/components/ui/PillButton';
import { PlayAllButtons } from '@/components/ui/PlayAllButtons';
import { ConfirmDialog, Sheet } from '@/components/ui/Sheet';
import { SortChips } from '@/components/ui/SortChips';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import {
  deletePlaylist,
  getPlaylist,
  getPlaylistEntries,
  removeFromPlaylist,
  renamePlaylist,
  type PlaylistEntry,
  type PlaylistSummary,
} from '@/database/playlistRepo';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { longPressMenu, playlistSheets, usePlaylistsVersion } from '@/services/playlistStore';
import { toast } from '@/services/toastStore';
import { colors, fonts, radius, spacing } from '@/theme/theme';
import { SOURCE_BADGE } from '@/types/UnifiedItem';
import { formatDuration, pluralize } from '@/utils/format';
import { NAME_ORDERS, sortByName, type NameOrder } from '@/utils/sortName';
import { useReload } from '@/utils/useReload';

const ORDERS: { label: string; order: 'own' | NameOrder }[] = [{ label: 'Eigene Reihenfolge', order: 'own' }, ...NAME_ORDERS];

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; playlist: PlaylistSummary; entries: PlaylistEntry[] }
  | { kind: 'missing' }
  | { kind: 'error'; message: string };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Eigene Playlist: abspielen, Songs entfernen, umbenennen, löschen (mit Rückfrage). */
export default function PlaylistScreen() {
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
      <FlatList
        data={entries}
        keyExtractor={(e) => String(e.entryId)}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.hero}>
              <Text style={styles.heroIcon}>{playlist.icon}</Text>
              <Text style={styles.count}>{pluralize(entries.length, 'Song', 'Songs')} • Eigene Playlist</Text>
            </View>
            <PlayAllButtons getItems={async () => items} disabled={entries.length === 0} />
            {entries.length > 1 ? <SortChips orders={ORDERS} value={order} onChange={setOrder} /> : null}
            <View style={styles.actions}>
              <PillButton label="✏️ Umbenennen" onPress={() => setRenaming(playlist.name)} style={styles.action} />
              <PillButton label="🗑 Löschen" variant="danger" onPress={() => setConfirmDelete(true)} style={styles.action} />
            </View>
          </View>
        }
        ListEmptyComponent={
          <StateView
            kind="empty"
            icon="🎶"
            title="Noch keine Songs"
            message="Halte in der Suche oder in einer Liste einen Song gedrückt oder tippe im Player auf „Zu Playlist hinzufügen“."
          />
        }
        renderItem={({ item: entry, index }) => (
          <TrackCard
            title={entry.item.title}
            subtitle={entry.item.artist}
            badge={SOURCE_BADGE[entry.item.source]}
            artworkUrl={entry.item.artworkUrl}
            onPress={() => AudioPlayerService.playItems(items, index)}
            onLongPress={longPressMenu(entry.item)}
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

const styles = StyleSheet.create({
  pad: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl },
  list: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
  header: { gap: spacing.lg, marginBottom: spacing.sm },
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
});
