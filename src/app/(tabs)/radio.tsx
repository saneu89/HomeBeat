import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/ui/Chip';
import { Screen } from '@/components/ui/Screen';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { radioStations } from '@/providers/radiobrowser';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { colors, fonts, spacing } from '@/theme/theme';
import type { UnifiedItem } from '@/types/UnifiedItem';

/** Kategorien wie in Vorschau v8; tag = Radio-Browser-Tag, alle Listen nur deutsche Sender. */
const CATEGORIES: { label: string; tag?: string }[] = [
  { label: 'Deutschland Top' },
  { label: 'Pop & Charts', tag: 'pop' },
  { label: 'Electronic', tag: 'electronic' },
  { label: 'Rock', tag: 'rock' },
  { label: 'Nachrichten', tag: 'news' },
];

type State = { kind: 'loading' } | { kind: 'ready'; stations: UnifiedItem[] } | { kind: 'error'; message: string };

export default function RadioScreen() {
  const [category, setCategory] = useState(0);
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: 'loading' });
    radioStations(CATEGORIES[category].tag, controller.signal)
      .then((stations) => setState({ kind: 'ready', stations }))
      .catch((e) => {
        if (!controller.signal.aborted) setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
      });
    return () => controller.abort();
  }, [category, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return (
    <Screen>
      <View style={styles.section}>
        <SectionHeader title="Live-Radio" right={<Text style={styles.sub}>40.000+ Sender</Text>} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {CATEGORIES.map((c, i) => (
            <Chip key={c.label} label={c.label} active={i === category} onPress={() => setCategory(i)} />
          ))}
        </ScrollView>
        {state.kind === 'loading' ? (
          <StateView kind="loading" message="Sender werden geladen …" />
        ) : state.kind === 'error' ? (
          <StateView kind="error" title="Sender konnten nicht geladen werden" message={state.message} onRetry={retry} />
        ) : state.stations.length === 0 ? (
          <StateView kind="empty" icon="📻" title="Keine Sender gefunden" message="In dieser Kategorie gibt es gerade keine erreichbaren Sender." />
        ) : (
          state.stations.map((s) => (
            <TrackCard
              key={s.id}
              title={s.title}
              subtitle={[s.artist, s.bitrateKbps && `${s.bitrateKbps} kbps`, s.codec].filter(Boolean).join(' • ')}
              artworkUrl={s.artworkUrl}
              fallbackIcon="📻"
              meta={<Text style={styles.live}>LIVE</Text>}
              onPress={() => AudioPlayerService.playItems([s])}
            />
          ))
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  chips: { gap: spacing.sm },
  sub: { color: colors.textMuted, fontSize: fonts.size.caption },
  live: { color: colors.accent, fontSize: fonts.size.caption, fontWeight: fonts.weight.semibold },
});
