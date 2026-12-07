import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { PlayAllButtons } from '@/components/ui/PlayAllButtons';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { DISCOVER } from '@/config/discover';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { loadDiscoverTile } from '@/services/DiscoverService';
import { longPressAddToPlaylist } from '@/services/playlistStore';
import { colors, fonts, spacing } from '@/theme/theme';
import { SOURCE_BADGE, type UnifiedItem } from '@/types/UnifiedItem';
import { formatDuration, pluralize } from '@/utils/format';

type State = { kind: 'loading' } | { kind: 'ready'; items: UnifiedItem[] } | { kind: 'error'; message: string };

/** Listenseite einer Entdecken-Kachel (Charts, Neuerscheinungen, Genre). */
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
      .catch((e: unknown) => setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) }));
  }, [tile]);

  useEffect(load, [load]);

  return (
    <DetailScreen title={tile?.title ?? 'Entdecken'}>
      {state.kind === 'loading' ? (
        <View style={styles.pad}>
          <StateView kind="loading" message="Songs werden geladen …" />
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
            <View style={styles.header}>
              <PlayAllButtons getItems={async () => state.items} />
              <Text style={styles.count}>{pluralize(state.items.length, 'Titel', 'Titel')}</Text>
            </View>
          }
          renderItem={({ item, index }) => (
            <TrackCard
              title={item.title}
              subtitle={[item.artist, item.album].filter(Boolean).join(' • ')}
              badge={SOURCE_BADGE[item.source]}
              artworkUrl={item.artworkUrl}
              onPress={() => AudioPlayerService.playItems(state.items, index)}
              onLongPress={longPressAddToPlaylist(item)}
              meta={[item.isExplicit ? 'E' : '', formatDuration(item.durationSec)].filter(Boolean).join(' · ')}
            />
          )}
        />
      )}
    </DetailScreen>
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
  header: { gap: spacing.md, marginBottom: spacing.sm },
  count: { color: colors.textMuted, fontSize: fonts.size.sm },
});
