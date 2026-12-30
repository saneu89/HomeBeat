import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { ReminderButton } from '@/components/ReminderButton';
import { PlayAllButtons } from '@/components/ui/PlayAllButtons';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { sectionTitle, type HomeSectionId } from '@/services/home';
import { loadHomeList, useHomeVersion, type HomeEntry } from '@/services/HomeService';
import { longPressMenu } from '@/services/playlistStore';
import { spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';
import { TYPE_ICON } from '@/types/UnifiedItem';
import { errorText } from '@/utils/errorText';
import { formatDuration } from '@/utils/format';
import { useReload } from '@/utils/useReload';

type State = { kind: 'loading' } | { kind: 'ready'; entries: HomeEntry[] } | { kind: 'error'; message: string };

/** „Alle anzeigen“ eines Startseiten-Abschnitts; mit `id` = mix die Songs dieses Mixes. */
export default function HomeListScreen() {
  const styles = useStyles();
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(() => {
    loadHomeList(id, name)
      .then((entries) => setState({ kind: 'ready', entries }))
      .catch((e: unknown) => setState({ kind: 'error', message: errorText(e) }));
  }, [id, name]);
  useReload(load, useHomeVersion());

  const songs = state.kind === 'ready' ? state.entries.map((e) => e.item).filter((i) => i.type === 'track') : [];
  return (
    <DetailScreen title={id === 'mix' ? `Mix: ${name}` : sectionTitle(id as HomeSectionId)}>
      {state.kind !== 'ready' || state.entries.length === 0 ? (
        <View style={styles.list}>
          {state.kind === 'loading' ? (
            <StateView kind="loading" />
          ) : state.kind === 'error' ? (
            <StateView kind="error" message={state.message} onRetry={load} />
          ) : (
            <StateView kind="empty" icon="🎧" title="Hier ist gerade nichts" message="Geh zurück und zieh die Startseite nach unten, um sie zu aktualisieren." />
          )}
        </View>
      ) : (
        <FlatList
          data={state.entries}
          keyExtractor={(e) => e.item.id}
          contentContainerStyle={styles.list}
          initialNumToRender={12}
          windowSize={7}
          ListHeaderComponent={songs.length > 1 ? <PlayAllButtons getItems={async () => songs} /> : undefined}
          renderItem={({ item: { item, sub, progress, onPress, upcoming, remove } }) => (
            <TrackCard
              title={item.title}
              subtitle={sub}
              artworkUrl={item.artworkUrl}
              round={item.type === 'artist'}
              fallbackIcon={item.icon ?? TYPE_ICON[item.type]}
              onPress={onPress}
              onLongPress={longPressMenu(item, remove)}
              downloadId={item.id}
              meta={upcoming ? <ReminderButton release={upcoming} /> : progress !== undefined ? `${Math.round(progress * 100)} %` : formatDuration(item.durationSec)}
            />
          )}
        />
      )}
    </DetailScreen>
  );
}

const useStyles = themedStyles(() => ({
  list: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
}));
