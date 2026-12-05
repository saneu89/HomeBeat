import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { PlayAllButtons } from '@/components/ui/PlayAllButtons';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { getProvider } from '@/providers';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { longPressAddToPlaylist } from '@/services/playlistStore';
import { colors, fonts, spacing } from '@/theme/theme';
import { parseItemId, SOURCE_BADGE, type UnifiedItem } from '@/types/UnifiedItem';
import { formatDuration } from '@/utils/format';

type Status = 'loading' | 'idle' | 'done' | { error: string };
type Pull = 'more' | 'done' | 'error';

/**
 * „Alle Songs“ eines Künstlers: lädt beim Scrollen seitenweise nach (Songliste der Quelle, danach
 * Titel aus Alben und Singles; Doppelte fasst die Quelle zusammen).
 */
export default function ArtistSongsScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const [items, setItems] = useState<UnifiedItem[]>([]);
  const [status, setStatus] = useState<Status>('loading');
  const gen = useRef<AsyncGenerator<UnifiedItem[], void, void> | null>(null);
  const loaded = useRef<UnifiedItem[]>([]);
  const pending = useRef<Promise<Pull> | null>(null);

  /** Nächste nicht leere Seite holen. Gleichzeitige Aufrufe teilen sich denselben Abruf. */
  const pull = useCallback((): Promise<Pull> => {
    if (pending.current) return pending.current;
    const source = gen.current;
    if (!source) return Promise.resolve('done');
    const run = (async (): Promise<Pull> => {
      setStatus('loading');
      try {
        for (;;) {
          const page = await source.next();
          if (source !== gen.current) return 'done';
          if (page.done) {
            setStatus('done');
            return 'done';
          }
          if (page.value.length > 0) {
            loaded.current = [...loaded.current, ...page.value];
            setItems(loaded.current);
            setStatus('idle');
            return 'more';
          }
        }
      } catch (e) {
        if (source === gen.current) setStatus({ error: e instanceof Error ? e.message : String(e) });
        return 'error';
      } finally {
        if (source === gen.current) pending.current = null;
      }
    })();
    pending.current = run;
    return run;
  }, []);

  const start = useCallback(() => {
    const provider = getProvider(parseItemId(id).source);
    gen.current?.return();
    loaded.current = [];
    pending.current = null;
    setItems([]);
    if (!provider?.artistSongs) {
      gen.current = null;
      setStatus({ error: 'Für diese Quelle gibt es keine Songliste des Künstlers.' });
      return;
    }
    gen.current = provider.artistSongs(id);
    void pull();
  }, [id, pull]);

  useEffect(() => {
    start();
    return () => {
      gen.current?.return();
      gen.current = null;
    };
  }, [start]);

  /** Für „Alle abspielen“: restliche Seiten laden, dann die vollständige Liste. */
  const loadAll = useCallback(async () => {
    let r: Pull = 'more';
    while (r === 'more') r = await pull();
    if (r === 'error') throw new Error('Nicht alle Songs konnten geladen werden.');
    return loaded.current;
  }, [pull]);

  const error = typeof status === 'object' ? status.error : null;

  return (
    <DetailScreen title={name ? `${name}: Alle Songs` : 'Alle Songs'}>
      {items.length === 0 && status === 'loading' ? (
        <View style={styles.pad}>
          <StateView kind="loading" message="Songs werden geladen …" />
        </View>
      ) : items.length === 0 && error ? (
        <View style={styles.pad}>
          <StateView kind="error" title="Songs konnten nicht geladen werden" message={error} onRetry={start} />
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
              <StateView kind="error" title="Weitere Songs konnten nicht geladen werden" message={error} onRetry={start} />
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
