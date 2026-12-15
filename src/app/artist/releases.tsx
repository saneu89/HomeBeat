import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Text, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { PlayAllButtons } from '@/components/ui/PlayAllButtons';
import { SortChips } from '@/components/ui/SortChips';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { getProvider } from '@/providers';
import type { ArtistReleases, ReleaseKind } from '@/providers/MusicProvider';
import { collectAlbumTracks } from '@/services/albums';
import { openDetail } from '@/services/details';
import { fonts, spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';
import { parseItemId } from '@/types/UnifiedItem';
import { errorText } from '@/utils/errorText';
import { NAME_ORDERS, sortByName, type NameOrder } from '@/utils/sortName';

type State = { kind: 'loading' } | { kind: 'ready'; data: ArtistReleases } | { kind: 'error'; message: string };
type Order = 'newest' | 'oldest' | NameOrder;

const ORDERS: { label: string; order: Order }[] = [
  { label: 'Neueste zuerst', order: 'newest' },
  { label: 'Älteste zuerst', order: 'oldest' },
  ...NAME_ORDERS,
];

const TITLE: Record<ReleaseKind, string> = { albums: 'Alle Alben', singles: 'Alle Singles & EPs' };

/** Vollständige Liste der Alben bzw. Singles & EPs eines Künstlers, sortierbar nach Jahr und Name. */
export default function ArtistReleasesScreen() {
  const styles = useStyles();
  const params = useLocalSearchParams<{ id: string; name?: string; kind: ReleaseKind }>();
  const { id, name } = params;
  const kind: ReleaseKind = params.kind === 'singles' ? 'singles' : 'albums';
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [order, setOrder] = useState<Order>('newest');

  const load = useCallback(() => {
    const provider = getProvider(parseItemId(id).source);
    if (!provider?.getArtistReleases) {
      setState({ kind: 'error', message: 'Für diese Quelle gibt es keine Diskografie.' });
      return;
    }
    setState({ kind: 'loading' });
    provider
      .getArtistReleases(id, kind)
      .then((data) => setState({ kind: 'ready', data }))
      .catch((e: unknown) => setState({ kind: 'error', message: errorText(e) }));
  }, [id, kind]);

  useEffect(load, [load]);

  const sorted = useMemo(() => {
    if (state.kind !== 'ready') return [];
    if (order === 'name' || order === 'nameDesc') return sortByName(state.data.items, order, (i) => i.title);
    // Ohne Jahr ans Ende; bei gleichem Jahr bleibt die Reihenfolge der Quelle (stabile Sortierung).
    const key = (y: number | undefined) => y ?? (order === 'newest' ? -Infinity : Infinity);
    return [...state.data.items].sort((a, b) =>
      order === 'newest' ? key(b.year) - key(a.year) : key(a.year) - key(b.year),
    );
  }, [state, order]);

  const title = name ? `${name}: ${TITLE[kind]}` : TITLE[kind];

  return (
    <DetailScreen title={title}>
      {state.kind === 'loading' ? (
        <View style={styles.pad}>
          <StateView kind="loading" message="Diskografie wird geladen …" />
        </View>
      ) : state.kind === 'error' ? (
        <View style={styles.pad}>
          <StateView kind="error" title="Diskografie konnte nicht geladen werden" message={state.message} onRetry={load} />
        </View>
      ) : sorted.length === 0 ? (
        <View style={styles.pad}>
          <StateView kind="empty" icon="💿" title={kind === 'albums' ? 'Keine Alben gefunden' : 'Keine Singles oder EPs gefunden'} />
        </View>
      ) : (
        <FlatList
          data={sorted}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          initialNumToRender={12}
          windowSize={7}
          ListHeaderComponent={
            <View style={styles.header}>
              <PlayAllButtons getItems={() => collectAlbumTracks(sorted)} />
              <SortChips orders={ORDERS} value={order} onChange={setOrder} />
              <Text style={styles.count}>
                {sorted.length} {kind === 'albums' ? (sorted.length === 1 ? 'Album' : 'Alben') : sorted.length === 1 ? 'Single/EP' : 'Singles & EPs'}
              </Text>
              {state.data.complete ? null : (
                <Text style={styles.warning}>
                  Die Quelle hat nur die ersten {sorted.length} geliefert, weitere konnten nicht nachgeladen werden. Später erneut
                  versuchen.
                </Text>
              )}
            </View>
          }
          renderItem={({ item }) => (
            <TrackCard
              title={item.title}
              subtitle={item.year ? String(item.year) : undefined}
              artworkUrl={item.artworkUrl}
              fallbackIcon="💿"
              onPress={() => openDetail(item)}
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
  warning: { color: colors.warning, fontSize: fonts.size.sm, lineHeight: 16 },
}));
