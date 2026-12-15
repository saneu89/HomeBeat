import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

import { CollectionHeader } from '@/components/CollectionHeader';
import { DetailScreen } from '@/components/DetailScreen';
import { PillButton } from '@/components/ui/PillButton';
import { SaveOfflineButton } from '@/components/ui/DownloadButton';
import { PlayAllButtons } from '@/components/ui/PlayAllButtons';
import { SongCard } from '@/components/ui/SongCard';
import { StateView } from '@/components/ui/StateView';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { isContainer, loadDetail, openedItem, type Detail } from '@/services/details';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';
import { TYPE_ICON, TYPE_LABEL, type UnifiedItem } from '@/types/UnifiedItem';
import { errorText } from '@/utils/errorText';
import { formatDuration, formatTotalDuration, pluralize } from '@/utils/format';

type State = { kind: 'loading' } | { kind: 'ready'; detail: Detail } | { kind: 'error'; message: string };

/** Detailseite: Album, Playlist, Hörbuch, Podcast (Titelliste) oder Einzelaufnahme (Beschreibung, ggf. Zeitmarken). */
export default function DetailPage() {
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = openedItem(id);
  return (
    <DetailScreen title={item ? TYPE_LABEL[item.type] : 'Details'}>
      {item ? (
        <DetailBody item={item} />
      ) : (
        <View style={styles.list}>
          <StateView kind="empty" icon="🔎" title="Nicht mehr geöffnet" message="Geh zurück und tippe den Eintrag noch einmal an." />
        </View>
      )}
    </DetailScreen>
  );
}

function DetailBody({ item }: { item: UnifiedItem }) {
  const styles = useStyles();
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(() => {
    setState({ kind: 'loading' });
    loadDetail(item)
      .then((detail) => setState({ kind: 'ready', detail }))
      .catch((e: unknown) => setState({ kind: 'error', message: errorText(e) }));
  }, [item]);

  useEffect(load, [load]);

  const detail = state.kind === 'ready' ? state.detail : null;
  const tracks = detail?.tracks ?? [];
  const context = isContainer(item) ? item : undefined; // ein DJ-Set ist selbst der Titel
  // Ab 500 Titeln holen die Quellen nicht weiter (siehe PLAYLIST_LIMIT, Deezer).
  const count = item.type === 'podcast' ? pluralize(tracks.length, 'Folge', 'Folgen') : `${tracks.length}${tracks.length >= 500 ? '+' : ''} Titel`;

  const header = (
    <CollectionHeader
      title={item.title}
      artworkUrl={item.artworkUrl}
      fallbackIcon={TYPE_ICON[item.type]}
      subtitle={item.artist}
      facts={[item.year, detail && !detail.single && count, formatTotalDuration(tracks)].filter(Boolean).join(' • ')}
      description={detail?.description}
      item={item}>
      {detail?.single ? (
        <PillButton label="▶ Abspielen" variant="primary" onPress={() => AudioPlayerService.playItems(tracks, 0, undefined, context)} style={styles.play} />
      ) : tracks.length > 0 ? (
        <PlayAllButtons getItems={async () => tracks} context={context} />
      ) : null}
      <SaveOfflineButton items={tracks} />
    </CollectionHeader>
  );

  if (!detail) {
    return (
      <View style={styles.list}>
        {header}
        {state.kind === 'error' ? (
          <StateView kind="error" title="Inhalt konnte nicht geladen werden" message={state.message} onRetry={load} />
        ) : (
          <StateView kind="loading" message="Titel werden geladen …" />
        )}
      </View>
    );
  }

  if (detail.single) {
    return (
      <FlatList
        data={detail.chapters}
        keyExtractor={(c) => String(c.startSec)}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View>
            {header}
            {detail.chapters.length > 0 ? <Text style={styles.hint}>Durchgehende Aufnahme – Antippen springt an die Stelle.</Text> : null}
          </View>
        }
        renderItem={({ item: chapter }) => (
          <Pressable
            onPress={() => AudioPlayerService.playAt(tracks[0], chapter.startSec)}
            accessibilityRole="button"
            accessibilityLabel={`${chapter.title}, ab ${formatDuration(chapter.startSec) || '0:00'}`}
            style={({ pressed }) => [styles.chapter, pressed && styles.chapterPressed]}>
            <Text style={styles.time}>{formatDuration(chapter.startSec) || '0:00'}</Text>
            <Text style={styles.chapterTitle} numberOfLines={2}>
              {chapter.title}
            </Text>
          </Pressable>
        )}
      />
    );
  }

  return (
    <FlatList
      data={tracks}
      // Ein Titel kann in einer Playlist mehrfach stehen.
      keyExtractor={(t, i) => `${i}:${t.id}`}
      contentContainerStyle={styles.list}
      initialNumToRender={12}
      windowSize={7}
      ListHeaderComponent={header}
      ListEmptyComponent={<StateView kind="empty" icon={TYPE_ICON[item.type]} title="Keine abspielbaren Titel" />}
      renderItem={({ item: track, index }) => <SongCard item={track} onPress={() => AudioPlayerService.playItems(tracks, index, undefined, context)} />}
    />
  );
}

const useStyles = themedStyles(({ colors }) => ({
  list: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
  play: { minHeight: 44, justifyContent: 'center' },
  hint: { color: colors.textMuted, fontSize: fonts.size.caption },
  chapter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    minHeight: 44,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
  },
  chapterPressed: { backgroundColor: colors.cardPressed, borderColor: colors.accentBorder },
  time: { color: colors.accentTextSoft, fontSize: fonts.size.caption, fontWeight: fonts.weight.semibold, minWidth: 52 },
  chapterTitle: { flex: 1, color: colors.text, fontSize: fonts.size.body },
}));
