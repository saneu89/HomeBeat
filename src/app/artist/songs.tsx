import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Text, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { PlayAllButtons } from '@/components/ui/PlayAllButtons';
import { SortChips } from '@/components/ui/SortChips';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { getProvider } from '@/providers';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { allowedPages } from '@/services/playbackSettings';
import { longPressMenu } from '@/services/playlistStore';
import { fonts, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { parseItemId, SOURCE_BADGE } from '@/types/UnifiedItem';
import { formatDuration } from '@/utils/format';
import { NAME_ORDERS, sortByName, type NameOrder } from '@/utils/sortName';
import { usePagedList } from '@/utils/usePagedList';

const ORDERS: { label: string; order: 'source' | NameOrder }[] = [{ label: 'Beliebte zuerst', order: 'source' }, ...NAME_ORDERS];

/**
 * „Alle Songs“ eines Künstlers: lädt beim Scrollen seitenweise nach (Songliste der Quelle, danach
 * Titel aus Alben und Singles; Doppelte fasst die Quelle zusammen).
 */
export default function ArtistSongsScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const createPager = useCallback(() => {
    const provider = getProvider(parseItemId(id).source);
    if (!provider?.artistSongs) throw new Error('Für diese Quelle gibt es keine Songliste des Künstlers.');
    return allowedPages(provider.artistSongs(id));
  }, [id]);
  const { items: loaded, status, error, pull, restart, loadAll } = usePagedList(createPager);
  const [order, setOrder] = useState<'source' | NameOrder>('source');

  // Nach Namen sortieren geht erst mit allen Songs, sonst rutschen nachgeladene dazwischen.
  const byName = order !== 'source';
  useEffect(() => {
    if (byName && status === 'idle') void pull();
  }, [byName, status, pull]);
  const collecting = byName && (status === 'idle' || status === 'loading');
  const sort = (songs: typeof loaded) => (order === 'source' ? songs : sortByName(songs, order, (s) => s.title, (s) => s.artist));
  const items = collecting ? [] : sort(loaded);

  return (
    <DetailScreen title={name ? `${name}: Alle Songs` : 'Alle Songs'}>
      {loaded.length === 0 && status === 'loading' ? (
        <View style={styles.pad}>
          <StateView kind="loading" message="Songs werden geladen …" />
        </View>
      ) : loaded.length === 0 && error ? (
        <View style={styles.pad}>
          <StateView kind="error" title="Songs konnten nicht geladen werden" message={error} onRetry={restart} />
        </View>
      ) : loaded.length === 0 ? (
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
              <PlayAllButtons getItems={async () => sort(await loadAll())} />
              <SortChips orders={ORDERS} value={order} onChange={setOrder} />
              <Text style={styles.count}>
                {loaded.length} {loaded.length === 1 ? 'Song' : 'Songs'}
                {collecting ? ' – zum Sortieren werden alle geladen …' : status === 'done' ? '' : ' – weitere werden beim Scrollen geladen'}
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
              onLongPress={longPressMenu(item)}
              downloadId={item.id}
              meta={[item.isExplicit ? 'E' : '', formatDuration(item.durationSec)].filter(Boolean).join(' · ')}
            />
          )}
        />
      )}
    </DetailScreen>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  pad: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl },
  list: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
  header: { gap: spacing.md, marginBottom: spacing.sm },
  count: { color: colors.textMuted, fontSize: fonts.size.sm },
  footer: { marginVertical: spacing.xl },
}));
