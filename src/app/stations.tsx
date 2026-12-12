import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { HeartButton } from '@/components/player/PlayerButtons';
import { DragList } from '@/components/ui/DragList';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { getFavoriteStations, setFavoriteStationOrder } from '@/database/libraryRepo';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { useFavoritesVersion } from '@/services/favoritesStore';
import { toast } from '@/services/toastStore';
import { colors, fonts, spacing } from '@/theme/theme';
import type { UnifiedItem } from '@/types/UnifiedItem';
import { pluralize, stationSubtitle } from '@/utils/format';
import { useReload } from '@/utils/useReload';

type State = { kind: 'loading' } | { kind: 'ready'; items: UnifiedItem[] } | { kind: 'error'; message: string };

/** Lieblingssender: antippen spielt, ♥ entfernt, am Griff ziehen sortiert. */
export default function StationsScreen() {
  const [state, setState] = useState<State>({ kind: 'loading' });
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

  return (
    <DetailScreen title="Lieblingssender">
      {state.kind === 'ready' && state.items.length > 0 ? (
        <DragList
          items={state.items}
          keyOf={(s) => s.id}
          labelOf={(s) => s.title}
          onReorder={reorder}
          header={<Text style={styles.count}>{pluralize(state.items.length, 'Sender', 'Sender')} • zum Sortieren am Griff ziehen</Text>}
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
                  {handle}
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

const styles = StyleSheet.create({
  pad: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl },
  count: { color: colors.textMuted, fontSize: fonts.size.caption, marginBottom: spacing.lg },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
});
