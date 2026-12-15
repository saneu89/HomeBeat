import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { HeartButton } from '@/components/player/PlayerButtons';
import { DragList } from '@/components/ui/DragList';
import { SortChips } from '@/components/ui/SortChips';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { getFavoriteStations, setFavoriteStationOrder } from '@/database/libraryRepo';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { useFavoritesVersion } from '@/services/favoritesStore';
import { toast } from '@/services/toastStore';
import { fonts, spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';
import type { UnifiedItem } from '@/types/UnifiedItem';
import { pluralize, stationSubtitle } from '@/utils/format';
import { NAME_ORDERS, sortByName, type NameOrder } from '@/utils/sortName';
import { useReload } from '@/utils/useReload';

type State = { kind: 'loading' } | { kind: 'ready'; items: UnifiedItem[] } | { kind: 'error'; message: string };

const ORDERS: { label: string; order: 'own' | NameOrder }[] = [{ label: 'Eigene Reihenfolge', order: 'own' }, ...NAME_ORDERS];

/** Lieblingssender: antippen spielt, ♥ entfernt, in der eigenen Reihenfolge sortiert Ziehen am Griff. */
export default function StationsScreen() {
  const styles = useStyles();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [order, setOrder] = useState<'own' | NameOrder>('own');
  const version = useFavoritesVersion();

  // `version`: neu laden, sobald ein Herz umgeschaltet wird.
  const load = useCallback(() => {
    getFavoriteStations()
      .then((items) => setState({ kind: 'ready', items }))
      .catch((e: unknown) => setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) }));
  }, []);
  useReload(load, version);

  const reorder = (items: UnifiedItem[]) => {
    setState({ kind: 'ready', items });
    setFavoriteStationOrder(items.map((i) => i.id)).catch((e: unknown) => {
      toast.show(`Reihenfolge konnte nicht gespeichert werden: ${e instanceof Error ? e.message : String(e)}`, 4000);
      load();
    });
  };

  const items = state.kind !== 'ready' ? [] : order === 'own' ? state.items : sortByName(state.items, order, (s) => s.title);

  return (
    <DetailScreen title="Lieblingssender">
      {items.length > 0 ? (
        <DragList
          items={items}
          keyOf={(s) => s.id}
          labelOf={(s) => s.title}
          onReorder={reorder}
          header={
            <View style={styles.header}>
              <SortChips orders={ORDERS} value={order} onChange={setOrder} />
              <Text style={styles.count}>
                {pluralize(items.length, 'Sender', 'Sender')}
                {order === 'own' ? ' • zum Sortieren am Griff ziehen' : ''}
              </Text>
            </View>
          }
          renderRow={(s, handle) => (
            <TrackCard
              title={s.title}
              subtitle={stationSubtitle(s)}
              artworkUrl={s.artworkUrl}
              fallbackIcon="📻"
              onPress={() => AudioPlayerService.playItems([s])}
              meta={
                <View style={styles.meta}>
                  <HeartButton item={s} />
                  {order === 'own' ? handle : null}
                </View>
              }
            />
          )}
        />
      ) : (
        <View style={styles.pad}>
          {state.kind === 'loading' ? (
            <StateView kind="loading" />
          ) : state.kind === 'error' ? (
            <StateView kind="error" title="Lieblingssender konnten nicht geladen werden" message={state.message} onRetry={load} />
          ) : (
            <StateView kind="empty" icon="📻" title="Noch keine Lieblingssender" message="Tippe im Radio-Tab auf ♡ bei einem Sender." />
          )}
        </View>
      )}
    </DetailScreen>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  pad: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl },
  header: { gap: spacing.lg, marginBottom: spacing.lg },
  count: { color: colors.textMuted, fontSize: fonts.size.caption },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
}));
