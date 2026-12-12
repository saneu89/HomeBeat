import { useCallback, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { HeartButton } from '@/components/player/PlayerButtons';
import { Chip } from '@/components/ui/Chip';
import { PlayAllButtons } from '@/components/ui/PlayAllButtons';
import { SongCard } from '@/components/ui/SongCard';
import { StateView } from '@/components/ui/StateView';
import { getFavoriteTracks } from '@/database/libraryRepo';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { isContainer, openDetail } from '@/services/details';
import { useFavoritesVersion } from '@/services/favoritesStore';
import { colors, fonts, spacing } from '@/theme/theme';
import { TYPE_LABEL, type UnifiedItem } from '@/types/UnifiedItem';
import { pluralize } from '@/utils/format';
import { sortFavorites, type FavoriteOrder } from '@/utils/lists';
import { useReload } from '@/utils/useReload';

const ORDERS: { label: string; order: FavoriteOrder }[] = [
  { label: 'Zuletzt hinzugefügt', order: 'added' },
  { label: 'Titel', order: 'title' },
  { label: 'Künstler', order: 'artist' },
];

type State = { kind: 'loading' } | { kind: 'ready'; items: UnifiedItem[] } | { kind: 'error'; message: string };

/** Alle Favoriten: Songs spielen ab hier, Alben und Playlists öffnen ihre Detailseite. */
export default function FavoritesScreen() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [order, setOrder] = useState<FavoriteOrder>('added');
  const version = useFavoritesVersion();

  // `version`: neu laden, sobald ein Herz hier oder im Mini-Player umgeschaltet wird.
  const load = useCallback(() => {
    getFavoriteTracks()
      .then((items) => setState({ kind: 'ready', items }))
      .catch((e: unknown) => setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) }));
  }, []);
  useReload(load, version);

  const items = state.kind === 'ready' ? sortFavorites(state.items, order) : [];
  const songs = items.filter((i) => !isContainer(i));

  return (
    <DetailScreen title="Favoriten">
      {state.kind !== 'ready' || items.length === 0 ? (
        <View style={styles.list}>
          {state.kind === 'loading' ? (
            <StateView kind="loading" />
          ) : state.kind === 'error' ? (
            <StateView kind="error" title="Favoriten konnten nicht geladen werden" message={state.message} onRetry={load} />
          ) : (
            <StateView kind="empty" icon="❤" title="Noch keine Favoriten" message="Tippe auf ♡ bei einem Song." />
          )}
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          initialNumToRender={12}
          windowSize={7}
          ListHeaderComponent={
            <View style={styles.header}>
              <Text style={styles.count}>{pluralize(items.length, 'Favorit', 'Favoriten')}</Text>
              <PlayAllButtons getItems={async () => songs} disabled={songs.length === 0} />
              <View style={styles.chips}>
                {ORDERS.map((o) => (
                  <Chip key={o.order} label={o.label} active={o.order === order} onPress={() => setOrder(o.order)} />
                ))}
              </View>
            </View>
          }
          renderItem={({ item }) => (
            <SongCard
              item={isContainer(item) ? { ...item, album: TYPE_LABEL[item.type] } : item}
              onPress={() => (isContainer(item) ? openDetail(item) : AudioPlayerService.playItems(songs, songs.indexOf(item)))}
              meta={<HeartButton item={item} />}
            />
          )}
        />
      )}
    </DetailScreen>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
  header: { gap: spacing.lg, marginBottom: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  count: { color: colors.textMuted, fontSize: fonts.size.caption },
});
