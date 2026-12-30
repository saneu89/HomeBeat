import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, Text, View } from 'react-native';

import { HomeRow } from '@/components/HomeRow';
import { PillButton } from '@/components/ui/PillButton';
import { Screen } from '@/components/ui/Screen';
import { StateView } from '@/components/ui/StateView';
import { greeting } from '@/services/home';
import { loadHome, useHomeVersion, type HomeSection } from '@/services/HomeService';
import { playbackSettings, usePlaybackSettings } from '@/services/playbackSettings';
import { RecommendationService } from '@/services/RecommendationService';
import { toast } from '@/services/toastStore';
import { fonts, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';

type LoadState = { kind: 'loading' } | { kind: 'ready'; sections: HomeSection[] } | { kind: 'error'; message: string };

/** Startseite (Plan v9.0, B2): sofort aus Datenbank und Zwischenspeicher, Neues kommt im Hintergrund dazu. */
export default function StartScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [searching, setSearching] = useState(false);
  const [pulling, setPulling] = useState(false);
  const { offlineMode } = usePlaybackSettings();
  const latest = useRef(0);

  const show = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const sections = await loadHome();
      if (turn === latest.current) setState({ kind: 'ready', sections });
    } catch (e) {
      if (turn === latest.current) setState({ kind: 'error', message: errorText(e) });
    }
  }, []);

  // Eintrag aus „Weiterhören“/„Kürzlich gehört“ entfernt: sofort neu laden (leere Abschnitte verschwinden).
  const homeVersion = useHomeVersion();
  useEffect(() => {
    if (homeVersion > 0) void show();
  }, [homeVersion, show]);

  useFocusEffect(
    useCallback(() => {
      void show();
      setSearching(true);
      RecommendationService.refresh()
        .then((changed) => (changed ? show() : undefined))
        .catch(() => undefined) // ohne Netz bleibt der letzte Stand
        .finally(() => setSearching(false));
    }, [show]),
  );

  const pull = async () => {
    setPulling(true);
    try {
      if (playbackSettings.get().offlineMode) toast.show('Im Offline-Modus gibt es keine neuen Vorschläge.');
      else await RecommendationService.refresh(true);
    } catch (e) {
      toast.show(`Neue Vorschläge konnten nicht geladen werden: ${errorText(e)}`, 4000);
    }
    await show();
    setPulling(false);
  };

  return (
    <Screen refreshControl={<RefreshControl refreshing={pulling} onRefresh={pull} colors={[colors.accent]} progressBackgroundColor={colors.card} />}>
      <Text style={styles.greeting} accessibilityRole="header">
        {greeting(new Date().getHours())}
      </Text>
      {state.kind === 'loading' ? (
        <StateView kind="loading" />
      ) : state.kind === 'error' ? (
        <StateView kind="error" message={state.message} onRetry={show} />
      ) : state.sections.length === 0 ? (
        <View style={styles.empty}>
          <StateView
            kind="empty"
            icon="🎧"
            title="Hier entsteht deine Startseite"
            message="Hör ein paar Songs oder folge Künstlern. Dann erscheinen hier deine Musik, Neuerscheinungen und Empfehlungen."
          />
          <PillButton label="Zur Suche" variant="primary" onPress={() => router.navigate('/search')} />
        </View>
      ) : (
        state.sections.map((s) => <HomeRow key={s.id} section={s} />)
      )}
      {searching && !pulling && !offlineMode && state.kind === 'ready' && state.sections.length > 0 ? (
        <Text style={styles.hint}>Neue Vorschläge werden gesucht …</Text>
      ) : null}
    </Screen>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  greeting: { color: colors.text, fontSize: 24, fontWeight: fonts.weight.heavy },
  empty: { gap: spacing.md },
  hint: { color: colors.textMuted, fontSize: fonts.size.caption, textAlign: 'center' },
}));
