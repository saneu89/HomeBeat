import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { CollectionHeader } from '@/components/CollectionHeader';
import { DetailScreen } from '@/components/DetailScreen';
import { PlayAllButtons } from '@/components/ui/PlayAllButtons';
import { SongCard } from '@/components/ui/SongCard';
import { StateView } from '@/components/ui/StateView';
import { DISCOVER } from '@/config/discover';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { isContainer, openDetail } from '@/services/details';
import { loadDiscoverTile } from '@/services/DiscoverService';
import { spacing } from '@/theme/theme';
import { countLabel, type UnifiedItem } from '@/types/UnifiedItem';
import { errorText } from '@/utils/errorText';
import { formatTotalDuration } from '@/utils/format';

type State = { kind: 'loading' } | { kind: 'ready'; items: UnifiedItem[] } | { kind: 'error'; message: string };

/** Listenseite einer Entdecken-Kachel: Songs spielen ab hier; Alben, Hörbücher, Podcasts und DJ-Sets öffnen ihre Detailseite. */
export default function DiscoverScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const tile = DISCOVER.flatMap((s) => s.tiles).find((t) => t.id === id);
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(() => {
    if (!tile) {
      setState({ kind: 'error', message: 'Diese Liste gibt es nicht.' });
      return;
    }
    setState({ kind: 'loading' });
    loadDiscoverTile(tile)
      .then((items) => setState({ kind: 'ready', items }))
      .catch((e: unknown) => setState({ kind: 'error', message: errorText(e) }));
  }, [tile]);

  useEffect(load, [load]);

  const songs = state.kind === 'ready' ? state.items.filter((i) => !isContainer(i)) : [];

  return (
    <DetailScreen title={tile?.title ?? 'Entdecken'}>
      {state.kind === 'loading' ? (
        <View style={styles.pad}>
          <StateView kind="loading" message="Inhalte werden geladen …" />
        </View>
      ) : state.kind === 'error' ? (
        <View style={styles.pad}>
          <StateView kind="error" title="Liste konnte nicht geladen werden" message={state.message} onRetry={load} />
        </View>
      ) : (
        <FlatList
          data={state.items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.pad}
          initialNumToRender={12}
          windowSize={7}
          ListHeaderComponent={
            <CollectionHeader
              title={tile?.title ?? ''}
              artworkUrl={state.items[0]?.artworkUrl}
              fallbackIcon="🎶"
              facts={[countLabel(state.items), formatTotalDuration(state.items)].filter(Boolean).join(' • ')}>
              {songs.length > 0 ? <PlayAllButtons getItems={async () => songs} /> : null}
            </CollectionHeader>
          }
          ListEmptyComponent={<StateView kind="empty" icon="🎶" title="Noch nichts hier" message="Hör noch ein paar Songs, dann füllt sich diese Liste." />}
          renderItem={({ item }) => (
            <SongCard
              item={item}
              onPress={() => (isContainer(item) || item.type === 'mix' ? openDetail(item) : AudioPlayerService.playItems(songs, songs.indexOf(item)))}
            />
          )}
        />
      )}
    </DetailScreen>
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
});
