import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { PlayAllButtons } from '@/components/ui/PlayAllButtons';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { getProvider } from '@/providers';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { longPressAddToPlaylist } from '@/services/playlistStore';
import { colors, fonts, spacing } from '@/theme/theme';
import { parseItemId, SOURCE_BADGE } from '@/types/UnifiedItem';
import { formatDuration } from '@/utils/format';
import { usePagedList } from '@/utils/usePagedList';

/**
 * „Alle Songs“ eines Künstlers: lädt beim Scrollen seitenweise nach (Songliste der Quelle, danach
 * Titel aus Alben und Singles; Doppelte fasst die Quelle zusammen).
 */
export default function ArtistSongsScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const createPager = useCallback(() => {
    const provider = getProvider(parseItemId(id).source);
    if (!provider?.artistSongs) throw new Error('Für diese Quelle gibt es keine Songliste des Künstlers.');
    return provider.artistSongs(id);
  }, [id]);
  const { items, status, error, pull, restart, loadAll } = usePagedList(createPager);

  return (
    <DetailScreen title={name ? `${name}: Alle Songs` : 'Alle Songs'}>
      {items.length === 0 && status === 'loading' ? (
        <View style={styles.pad}>
          <StateView kind="loading" message="Songs werden geladen …" />
        </View>
      ) : items.length === 0 && error ? (
        <View style={styles.pad}>
          <StateView kind="error" title="Songs konnten nicht geladen werden" message={error} onRetry={restart} />
        </View>
      ) : items.length === 0 ? (
        <View style={styles.pad}>
          <StateView kind="empty" icon="🎤" title="Keine Songs gefunden" />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          initialNumToRender={12}
          windowSize={7}
          onEndReachedThreshold={0.6}
          onEndReached={() => {
            if (status === 'idle') void pull();
          }}
          ListHeaderComponent={
            <View style={styles.header}>
              <PlayAllButtons getItems={loadAll} />
              <Text style={styles.count}>
                {items.length} {items.length === 1 ? 'Song' : 'Songs'}
                {status === 'done' ? '' : ' – weitere werden beim Scrollen geladen'}
              </Text>
            </View>
          }
          ListFooterComponent={
            status === 'loading' ? (
              <ActivityIndicator color={colors.accent} style={styles.footer} />
            ) : error ? (
              <StateView kind="error" title="Weitere Songs konnten nicht geladen werden" message={error} onRetry={restart} />
            ) : undefined
          }
          renderItem={({ item, index }) => (
            <TrackCard
              title={item.title}
              subtitle={[item.artist, item.album].filter(Boolean).join(' • ')}
              badge={SOURCE_BADGE[item.source]}
              artworkUrl={item.artworkUrl}
              onPress={() => AudioPlayerService.playItems(items, index)}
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
  pad: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl },
  list: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
  header: { gap: spacing.md, marginBottom: spacing.sm },
  count: { color: colors.textMuted, fontSize: fonts.size.sm },
  footer: { marginVertical: spacing.xl },
});
