import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { PillButton } from '@/components/ui/PillButton';
import { ConfirmDialog } from '@/components/ui/Sheet';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { clearRecognized, deleteRecognized, expiresAt, getKeepDays, listRecognized, RECENT_MS, type KeepDays, type RecognizedEntry } from '@/database/recognizedRepo';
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

type State = { kind: 'loading' } | { kind: 'ready'; entries: RecognizedEntry[]; keep: KeepDays } | { kind: 'error'; message: string };

const when = (at: number) =>
  new Date(at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const DAY_MS = 24 * 60 * 60 * 1000;
function deletion(at: number, keep: KeepDays): string | null {
  const days = Math.ceil((expiresAt(at, keep) - Date.now()) / DAY_MS);
  return Number.isFinite(days) ? `wird in ${pluralize(Math.max(1, days), 'Tag', 'Tagen')} gelöscht` : null;
}

/**
 * Liste „Erkannt“ (Plan v9.2, v9.3 Block 3): neueste oben, antippen spielt, ✕ entfernt einen Eintrag.
 * Aus der Bibliothek nur die letzten 24 Stunden, mit `?all=1` (Einstellungen → Bibliothek) alle noch gespeicherten.
 */
export default function RecognizedScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const all = useLocalSearchParams<{ all?: string }>().all === '1';
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [confirmAll, setConfirmAll] = useState(false);

  const load = useCallback(() => {
    Promise.all([listRecognized(all ? 5000 : 500, all ? 0 : Date.now() - RECENT_MS), getKeepDays()])
      .then(([entries, keep]) => setState({ kind: 'ready', entries, keep }))
      .catch((e: unknown) => setState({ kind: 'error', message: errorText(e) }));
  }, [all]);
  useReload(load, all ? 'alle' : 'neu');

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
    // Aus der Bibliothek nur die gezeigten, ältere bleiben bis zu ihrer Frist.
    const shown = state.kind === 'ready' ? state.entries : [];
    (all ? clearRecognized() : Promise.all(shown.map((e) => deleteRecognized(e.songKey)))).then(load, (e: unknown) => toast.show(errorText(e), 4000));
  };

  const recognizeButton = songRecognitionAvailable() ? <PillButton label="Song erkennen" variant="primary" onPress={() => router.push('/recognize')} /> : null;

  return (
    <DetailScreen title={all ? 'Erkannte Songs' : 'Erkannt'}>
      {state.kind === 'loading' ? <StateView kind="loading" /> : null}
      {state.kind === 'error' ? <StateView kind="error" message={state.message} onRetry={load} /> : null}
      {state.kind === 'ready' && state.entries.length === 0 ? (
        <View style={styles.empty}>
          <StateView
            kind="empty"
            icon="🎙"
            title={all ? 'Keine erkannten Songs' : 'In den letzten 24 Stunden nichts erkannt'}
            message="Tippe in der Suche auf das Mikrofon, um einen Song zu erkennen."
          />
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
              subtitle={[entry.artist, when(entry.recognizedAt), all && deletion(entry.recognizedAt, state.keep)].filter(Boolean).join(' • ')}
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
        title={all ? 'Alle erkannten Songs löschen?' : 'Diese erkannten Songs löschen?'}
        message="Favoriten und Playlists bleiben, wie sie sind."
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
