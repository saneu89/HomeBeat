import { router } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { DiscoverGrid } from '@/components/DiscoverGrid';
import { SearchField } from '@/components/ui/SearchField';
import { StateView } from '@/components/ui/StateView';
import { TopHitCard } from '@/components/ui/TopHitCard';
import { TrackCard } from '@/components/ui/TrackCard';
import { getProvider } from '@/providers';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { normalizeQuery } from '@/services/matching';
import { rankResults, type RankedResults } from '@/services/searchRanking';
import { colors, fonts, spacing } from '@/theme/theme';
import { SOURCE_BADGE, type UnifiedItem } from '@/types/UnifiedItem';
import { formatDuration } from '@/utils/format';

type SearchState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; ranked: RankedResults; all: UnifiedItem[] }
  | { kind: 'error'; message: string };

const TYPE_LABEL: Record<UnifiedItem['type'], string> = {
  track: 'Song',
  album: 'Album',
  artist: 'Künstler',
  playlist: 'Playlist',
  station: 'Sender',
  audiobook: 'Hörbuch',
  podcast_episode: 'Podcast',
  mix: 'DJ-Set',
};

const TYPE_ICON: Record<UnifiedItem['type'], string> = {
  track: '🎵',
  album: '💿',
  artist: '🎤',
  playlist: '🎶',
  station: '📻',
  audiobook: '📖',
  podcast_episode: '🎙',
  mix: '🎧',
};

export default function SearchScreen() {
  const [query, setQuery] = useState('');
  const [state, setState] = useState<SearchState>({ kind: 'idle' });
  const abortRef = useRef<AbortController | null>(null);

  const runSearch = useCallback(async (q: string) => {
    const normalized = normalizeQuery(q);
    if (!normalized) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ kind: 'loading' });
    try {
      const items = await getProvider('yt')!.search(normalized, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const ranked = rankResults(normalized, items);
      setState({ kind: 'ready', ranked, all: ranked.topHit ? [ranked.topHit, ...ranked.items] : ranked.items });
    } catch (e) {
      if (controller.signal.aborted) return;
      setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  /** Feld geleert → laufende Suche abbrechen und wieder die Entdecken-Kacheln zeigen. */
  const changeQuery = useCallback((text: string) => {
    setQuery(text);
    if (text.trim()) return;
    abortRef.current?.abort();
    setState({ kind: 'idle' });
  }, []);

  /** Antippen eines Songs: alle Songs der Trefferliste ab diesem Song in die Warteschlange. */
  const play = useCallback((item: UnifiedItem, items: UnifiedItem[]) => {
    const tracks = items.filter((i) => i.type === 'track');
    AudioPlayerService.playItems(tracks, Math.max(0, tracks.indexOf(item)));
  }, []);

  const open = useCallback(
    (item: UnifiedItem, items: UnifiedItem[]) => {
      if (item.type === 'track') play(item, items);
      else if (item.type === 'artist') router.push({ pathname: '/artist/[id]', params: { id: item.id, name: item.title } });
    },
    [play],
  );

  return (
    <View style={styles.container}>
      <View style={styles.top}>
        <SearchField
          value={query}
          onChangeText={changeQuery}
          onSubmitEditing={() => runSearch(query)}
          placeholder="Songs, Künstler, Alben, Hörbücher …"
          accessibilityLabel="Suche"
        />
        <Text style={styles.hint}>
          Die Suche läuft in dieser Testversion vorerst nur über YouTube Music. Weitere Quellen folgen im nächsten
          Ausbauschritt.
        </Text>
      </View>

      {state.kind === 'idle' ? (
        <DiscoverGrid />
      ) : state.kind === 'loading' ? (
        <View style={styles.pad}>
          <StateView kind="loading" message="Suche läuft …" />
        </View>
      ) : state.kind === 'error' ? (
        <View style={styles.pad}>
          <StateView
            kind="error"
            title="Suche fehlgeschlagen"
            message={`Keine Verbindung zu YouTube Music.\n${state.message}`}
            onRetry={() => runSearch(query)}
          />
        </View>
      ) : state.all.length === 0 ? (
        <View style={styles.pad}>
          <StateView kind="empty" icon="🤷" title="Keine Treffer" message="Versuch es mit einem anderen Suchbegriff." />
        </View>
      ) : (
        <FlatList
          data={state.ranked.items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={12}
          windowSize={7}
          ListHeaderComponent={
            state.ranked.topHit ? (
              <TopHitCard
                item={state.ranked.topHit}
                label={TYPE_LABEL[state.ranked.topHit.type]}
                badge={SOURCE_BADGE[state.ranked.topHit.source]}
                onPress={() => open(state.ranked.topHit!, state.all)}
              />
            ) : undefined
          }
          renderItem={({ item }) => (
            <TrackCard
              title={item.title}
              subtitle={[TYPE_LABEL[item.type], item.artist, item.album].filter(Boolean).join(' • ')}
              badge={SOURCE_BADGE[item.source]}
              artworkUrl={item.artworkUrl}
              fallbackIcon={TYPE_ICON[item.type]}
              onPress={item.type === 'track' || item.type === 'artist' ? () => open(item, state.all) : undefined}
              meta={[item.isExplicit ? 'E' : '', formatDuration(item.durationSec)].filter(Boolean).join(' · ')}
            />
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  top: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, gap: spacing.md },
  hint: { color: colors.textMuted, fontSize: fonts.size.sm, lineHeight: 16 },
  pad: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl },
  list: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
});
