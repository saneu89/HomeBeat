import { useCallback, useState } from 'react';
import { FlatList, Text, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { DownloadButton } from '@/components/ui/DownloadButton';
import { PillButton } from '@/components/ui/PillButton';
import { PlayAllButtons } from '@/components/ui/PlayAllButtons';
import { ConfirmDialog } from '@/components/ui/Sheet';
import { SongCard } from '@/components/ui/SongCard';
import { StateView } from '@/components/ui/StateView';
import { listDownloadItems } from '@/database/downloadRepo';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { DownloadService, useDownloadBlock, useDownloadInfos, type DownloadInfo } from '@/services/DownloadService';
import { toast } from '@/services/toastStore';
import { fonts, spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';
import type { UnifiedItem } from '@/types/UnifiedItem';
import { formatBytes, pluralize } from '@/utils/format';
import { useReload } from '@/utils/useReload';

type State = { kind: 'loading' } | { kind: 'ready'; items: UnifiedItem[] } | { kind: 'error'; message: string };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function statusText(info: DownloadInfo | undefined): string | undefined {
  switch (info?.status) {
    case 'downloading':
      return info.total ? `↓ ${formatBytes(info.done)} von ${formatBytes(info.total)}` : '↓ Wird geladen …';
    case 'queued':
    case 'paused':
      return 'In der Warteschlange';
    case 'error':
      return `⚠ ${info.error?.split('\n')[0] ?? 'Fehlgeschlagen'}`;
    default:
      return undefined;
  }
}

/** Offline-Downloads: fertige Songs, Warteschlange, Speicherplatz, „Alle Downloads löschen“. */
export default function DownloadsScreen() {
  const styles = useStyles();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [confirmAll, setConfirmAll] = useState(false);
  const infos = useDownloadInfos();
  const block = useDownloadBlock();
  // Nur neu laden, wenn Songs dazukommen oder wegfallen – nicht bei jedem Fortschritt.
  const idsKey = [...infos.keys()].join('|');

  const load = useCallback(() => {
    listDownloadItems()
      .then((items) => setState({ kind: 'ready', items }))
      .catch((e: unknown) => setState({ kind: 'error', message: errorText(e) }));
  }, []);
  useReload(load, idsKey);

  const items = state.kind === 'ready' ? state.items.filter((i) => infos.has(i.id)) : [];
  const done = items.filter((i) => infos.get(i.id)?.status === 'done');
  const failed = items.filter((i) => infos.get(i.id)?.status === 'error');
  const blockText = DownloadService.describeBlock(block);
  const waiting = items.length - done.length - failed.length;

  const removeAll = () => {
    setConfirmAll(false);
    DownloadService.removeAll().then(
      () => toast.show('Alle Downloads gelöscht'),
      (e: unknown) => toast.show(`Löschen fehlgeschlagen: ${errorText(e)}`, 4000),
    );
  };

  return (
    <DetailScreen title="Offline-Downloads">
      {items.length > 0 ? (
        <FlatList
          data={items}
          keyExtractor={(i) => i.id}
          contentContainerStyle={styles.list}
          initialNumToRender={12}
          windowSize={7}
          ListHeaderComponent={
            <View style={styles.header}>
              <Text style={styles.count}>
                {pluralize(done.length, 'Song', 'Songs')} offline • {formatBytes(DownloadService.usedBytes())} belegt •{' '}
                {formatBytes(DownloadService.freeBytes())} frei
              </Text>
              {waiting > 0 ? <Text style={styles.count}>{pluralize(waiting, 'Download', 'Downloads')} ausstehend</Text> : null}
              {blockText && waiting > 0 ? <Text style={styles.block}>{blockText}</Text> : null}
              <PlayAllButtons getItems={async () => done} disabled={done.length === 0} />
              <View style={styles.actions}>
                {failed.length > 0 ? (
                  <PillButton label={`Fehlgeschlagene erneut versuchen (${failed.length})`} onPress={() => DownloadService.retry(failed.map((i) => i.id))} />
                ) : null}
                <PillButton label="🗑 Alle Downloads löschen" variant="danger" onPress={() => setConfirmAll(true)} />
              </View>
            </View>
          }
          renderItem={({ item }) => {
            const info = infos.get(item.id);
            return (
              <SongCard
                item={item}
                detail={statusText(info)}
                onPress={() =>
                  info?.status === 'done' ? AudioPlayerService.playItems(done, done.indexOf(item)) : AudioPlayerService.playItems([item])
                }
                meta={<DownloadButton item={item} size={24} />}
              />
            );
          }}
        />
      ) : (
        <View style={styles.pad}>
          {state.kind === 'loading' ? (
            <StateView kind="loading" />
          ) : state.kind === 'error' ? (
            <StateView kind="error" title="Downloads konnten nicht geladen werden" message={state.message} onRetry={load} />
          ) : (
            <StateView
              kind="empty"
              icon="✈"
              title="Noch nichts heruntergeladen"
              message="Tippe im Player auf ↓, halte einen Song gedrückt oder nutze „Offline speichern“ bei Alben, Playlists und Favoriten."
            />
          )}
        </View>
      )}
      <ConfirmDialog
        visible={confirmAll}
        title="Alle Downloads löschen?"
        message="Alle heruntergeladenen Songs werden vom Handy gelöscht. Playlists und Favoriten bleiben."
        okLabel="Alle löschen"
        onCancel={() => setConfirmAll(false)}
        onOk={removeAll}
      />
    </DetailScreen>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  pad: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl },
  list: { paddingHorizontal: spacing.screen, paddingBottom: spacing.xxxl, gap: spacing.sm },
  header: { gap: spacing.lg, marginBottom: spacing.lg },
  count: { color: colors.textMuted, fontSize: fonts.size.caption },
  block: { color: colors.danger, fontSize: fonts.size.caption },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
}));
