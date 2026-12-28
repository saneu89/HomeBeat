import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { PillButton } from '@/components/ui/PillButton';
import { ConfirmDialog } from '@/components/ui/Sheet';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { clearRecognized, deleteRecognized, listRecognized, type RecognizedEntry } from '@/database/recognizedRepo';
import { songRecognitionAvailable } from '@/providers/shazam';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { longPressMenu } from '@/services/playlistStore';
import { playableItem, recognizedItem } from '@/services/recognition';
import { toast } from '@/services/toastStore';
import { fonts, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';
import { pluralize } from '@/utils/format';
import { useReload } from '@/utils/useReload';

type State = { kind: 'loading' } | { kind: 'ready'; entries: RecognizedEntry[] } | { kind: 'error'; message: string };

const when = (at: number) =>
  new Date(at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Liste „Erkannt“ (Plan v9.2): neueste oben, antippen spielt, ✕ entfernt einen Eintrag. */
export default function RecognizedScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [confirmAll, setConfirmAll] = useState(false);

  const load = useCallback(() => {
    listRecognized()
      .then((entries) => setState({ kind: 'ready', entries }))
      .catch((e: unknown) => setState({ kind: 'error', message: errorText(e) }));
  }, []);
  useReload(load, '');

  const play = async (entry: RecognizedEntry) => {
    try {
      await AudioPlayerService.playItems([await playableItem(entry)]);
    } catch (e) {
      toast.show(errorText(e), 4000);
    }
  };
  const remove = (entry: RecognizedEntry) => deleteRecognized(entry.songKey).then(load, (e: unknown) => toast.show(errorText(e), 4000));
  const removeAll = () => {
    setConfirmAll(false);
    clearRecognized().then(load, (e: unknown) => toast.show(errorText(e), 4000));
  };

  const recognizeButton = songRecognitionAvailable() ? <PillButton label="Song erkennen" variant="primary" onPress={() => router.push('/recognize')} /> : null;

  return (
    <DetailScreen title="Erkannt">
      {state.kind === 'loading' ? <StateView kind="loading" /> : null}
      {state.kind === 'error' ? <StateView kind="error" message={state.message} onRetry={load} /> : null}
      {state.kind === 'ready' && state.entries.length === 0 ? (
        <View style={styles.empty}>
          <StateView kind="empty" icon="🎙" title="Noch nichts erkannt" message="Tippe in der Suche auf das Mikrofon, um einen Song zu erkennen." />
          {recognizeButton}
        </View>
      ) : null}
      {state.kind === 'ready' && state.entries.length > 0 ? (
        <FlatList
          data={state.entries}
          keyExtractor={(e) => e.songKey}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <View style={styles.header}>
              <Text style={styles.count}>{pluralize(state.entries.length, 'Song', 'Songs')}</Text>
              <View style={styles.headerButtons}>
                {recognizeButton}
                <PillButton label="Alle löschen" onPress={() => setConfirmAll(true)} />
              </View>
            </View>
          }
          renderItem={({ item: entry }) => (
            <TrackCard
              title={entry.title}
              subtitle={`${entry.artist} • ${when(entry.recognizedAt)}`}
              artworkUrl={entry.artworkUrl}
              onPress={() => void play(entry)}
              onLongPress={longPressMenu(recognizedItem(entry))}
              meta={
                <Pressable onPress={() => void remove(entry)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${entry.title} aus „Erkannt“ entfernen`}>
                  <Ionicons name="close" size={20} color={colors.textMuted} />
                </Pressable>
              }
            />
          )}
        />
      ) : null}
      <ConfirmDialog
        visible={confirmAll}
        title="Alle erkannten Songs löschen?"
        message="Die Liste „Erkannt“ wird geleert. Favoriten und Playlists bleiben, wie sie sind."
        okLabel="Alle löschen"
        onOk={removeAll}
        onCancel={() => setConfirmAll(false)}
      />
    </DetailScreen>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  list: { paddingHorizontal: spacing.screen, paddingBottom: spacing.xxxl, gap: spacing.sm },
  header: { gap: spacing.md, paddingBottom: spacing.md },
  headerButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  count: { color: colors.textMuted, fontSize: fonts.size.body },
  empty: { alignItems: 'center', gap: spacing.lg },
}));
