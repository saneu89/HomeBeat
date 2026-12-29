import Ionicons from '@expo/vector-icons/Ionicons';
import TrackPlayer from '@rntp/player';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { DetailScreen } from '@/components/DetailScreen';
import { Artwork } from '@/components/ui/Artwork';
import { PillButton } from '@/components/ui/PillButton';
import { listRecognized, RECENT_MS } from '@/database/recognizedRepo';
import { microphoneAccess, recognizeSong, requestMicrophone, type RecognizedSong } from '@/providers/shazam';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { toggleFavoriteItem, useIsFavorite } from '@/services/favoritesStore';
import { playlistSheets } from '@/services/playlistStore';
import { playableItem, recognizedItem, rememberRecognized } from '@/services/recognition';
import { openArtistByName } from '@/services/SuggestionService';
import { toast } from '@/services/toastStore';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';

import LocalMusic from '../../modules/local-music/index';

type Phase =
  | { kind: 'checking' }
  | { kind: 'ask' }
  | { kind: 'denied' }
  | { kind: 'listening' }
  | { kind: 'match'; song: RecognizedSong }
  | { kind: 'none' }
  | { kind: 'stopped' }
  | { kind: 'unavailable'; reason: string };

/** Vollbild „Song erkennen“ (Plan v9.2, S1/S2). Das Mikrofon läuft nur, solange „Hört zu …“ zu sehen ist. */
export default function RecognizeScreen() {
  const styles = useStyles();
  const [phase, setPhase] = useState<Phase>({ kind: 'checking' });
  const [count, setCount] = useState(0);
  const listening = useRef<AbortController | null>(null);
  const pausedMusic = useRef(false);

  const loadCount = useCallback(() => {
    listRecognized(500, Date.now() - RECENT_MS).then((l) => setCount(l.length), () => undefined);
  }, []);

  const stopListening = useCallback(() => {
    listening.current?.abort();
    listening.current = null;
    if (pausedMusic.current) {
      pausedMusic.current = false;
      AudioPlayerService.resume();
    }
  }, []);

  const listen = useCallback(async () => {
    stopListening();
    const controller = new AbortController();
    listening.current = controller;
    setPhase({ kind: 'listening' });
    // Eigene Musik würde mitgehört: anhalten und danach weiterspielen.
    if (TrackPlayer.isPlaying()) {
      pausedMusic.current = true;
      AudioPlayerService.togglePlayPause();
    }
    const result = await recognizeSong(controller.signal);
    if (listening.current !== controller) return;
    stopListening();
    switch (result.kind) {
      case 'match':
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        await rememberRecognized(result.song).catch(() => undefined);
        loadCount();
        return setPhase({ kind: 'match', song: result.song });
      case 'none':
        return setPhase({ kind: 'none' });
      case 'unavailable':
        return setPhase({ kind: 'unavailable', reason: errorText(new Error(result.reason)) });
      case 'cancelled':
        return setPhase({ kind: 'stopped' });
    }
  }, [loadCount, stopListening]);

  const start = useCallback(async () => {
    const access = await microphoneAccess().catch(() => 'denied' as const);
    if (access === 'granted') void listen();
    else setPhase({ kind: access === 'ask' ? 'ask' : 'denied' });
  }, [listen]);

  useEffect(() => {
    loadCount();
    void start();
    // Verlassen, Hintergrund oder Anruf beenden das Zuhören sofort.
    const interrupt = () => {
      if (!listening.current) return;
      stopListening();
      setPhase({ kind: 'stopped' });
    };
    const app = AppState.addEventListener('change', (s) => s !== 'active' && interrupt());
    const call = LocalMusic?.addListener('onCallChange', ({ inCall }) => inCall && interrupt());
    return () => {
      app.remove();
      call?.remove();
      stopListening();
    };
  }, [loadCount, start, stopListening]);

  const allow = async () => {
    if (await requestMicrophone().catch(() => false)) void listen();
    else setPhase({ kind: 'denied' });
  };

  return (
    <DetailScreen title="Song erkennen">
      <ScrollView contentContainerStyle={styles.content}>
        {count > 0 ? (
          <Pressable onPress={() => router.push('/recognized')} accessibilityRole="button" style={({ pressed }) => [styles.listLink, pressed && styles.pressed]}>
            <Text style={styles.listLinkText}>Erkannt ({count})</Text>
            <Ionicons name="chevron-forward" size={18} style={styles.listLinkText} />
          </Pressable>
        ) : null}

        {phase.kind === 'listening' || phase.kind === 'checking' ? (
          <View style={styles.center}>
            <Pulse active={phase.kind === 'listening'} />
            <Text style={styles.title} accessibilityLiveRegion="polite">
              {phase.kind === 'listening' ? 'Hört zu …' : ' '}
            </Text>
            <Text style={styles.hint}>Halte das Handy in Richtung der Musik.</Text>
            <PillButton label="Abbrechen" onPress={() => router.back()} />
          </View>
        ) : null}

        {phase.kind === 'ask' || phase.kind === 'denied' ? (
          <View style={styles.center}>
            <Ionicons name="mic-outline" size={56} style={styles.bigIcon} />
            <Text style={styles.title}>Mikrofon für die Songerkennung</Text>
            <Text style={styles.hint}>
              HomeBeat hört nur zu, solange du auf „Song erkennen“ tippst. Der Ton bleibt auf dem Handy, verschickt wird nur ein Fingerabdruck der Musik.
            </Text>
            {phase.kind === 'ask' ? (
              <PillButton label="Mikrofon erlauben" variant="primary" onPress={allow} />
            ) : (
              <>
                <Text style={styles.hint}>Der Zugriff aufs Mikrofon ist ausgeschaltet. Du kannst ihn in den Einstellungen des Handys erlauben.</Text>
                <PillButton label="Zu den App-Einstellungen" variant="primary" onPress={() => Linking.openSettings()} />
              </>
            )}
          </View>
        ) : null}

        {phase.kind === 'none' ? (
          <View style={styles.center}>
            <Ionicons name="musical-notes-outline" size={56} style={styles.bigIcon} />
            <Text style={styles.title}>Kein Song erkannt – näher an die Musik und nochmal versuchen</Text>
            <PillButton label="Nochmal" variant="primary" onPress={() => void listen()} />
          </View>
        ) : null}

        {phase.kind === 'stopped' ? (
          <View style={styles.center}>
            <Ionicons name="mic-off-outline" size={56} style={styles.bigIcon} />
            <Text style={styles.title}>Zuhören beendet</Text>
            <PillButton label="Nochmal" variant="primary" onPress={() => void listen()} />
          </View>
        ) : null}

        {phase.kind === 'unavailable' ? (
          <View style={styles.center}>
            <Ionicons name="cloud-offline-outline" size={56} style={styles.bigIcon} />
            <Text style={styles.title}>Die Songerkennung ist gerade nicht verfügbar</Text>
            <Text style={styles.hint}>{phase.reason}</Text>
            <PillButton label="Nochmal" variant="primary" onPress={() => void listen()} />
          </View>
        ) : null}

        {phase.kind === 'match' ? <Match song={phase.song} onAgain={() => void listen()} /> : null}
      </ScrollView>
    </DetailScreen>
  );
}

function Pulse({ active }: { active: boolean }) {
  const { colors, reduceMotion } = useTheme();
  const styles = useStyles();
  const grow = useSharedValue(0);
  useEffect(() => {
    if (active && !reduceMotion) grow.value = withRepeat(withTiming(1, { duration: 1100, easing: Easing.out(Easing.quad) }), -1);
    return () => cancelAnimation(grow);
  }, [active, reduceMotion, grow]);
  const ring = useAnimatedStyle(() => ({ transform: [{ scale: 1 + grow.value * 0.45 }], opacity: 0.5 * (1 - grow.value) }));
  return (
    <View style={styles.pulse}>
      <Animated.View style={[styles.ring, ring]} />
      <View style={styles.core}>
        <Ionicons name="mic" size={52} color={colors.onAccent} />
      </View>
    </View>
  );
}

function Match({ song, onAgain }: { song: RecognizedSong; onAgain: () => void }) {
  const styles = useStyles();
  const item = recognizedItem(song);
  const favorite = useIsFavorite(item.id);
  const [starting, setStarting] = useState(false);

  const play = async () => {
    setStarting(true);
    try {
      await AudioPlayerService.playItems([await playableItem(song)]);
    } catch (e) {
      toast.show(errorText(e), 4000);
    } finally {
      setStarting(false);
    }
  };
  const toArtist = async () => {
    if (!(await openArtistByName(song.artist).catch(() => false))) toast.show(`„${song.artist}“ nicht gefunden`);
  };

  return (
    <View style={styles.center}>
      <Artwork uri={song.artworkUrl} style={styles.cover} fallback={<View style={[styles.cover, styles.coverEmpty]} />} accessibilityIgnoresInvertColors />
      <Text style={styles.title} accessibilityRole="header">
        {song.title}
      </Text>
      <Text style={styles.artist}>{song.artist}</Text>
      {song.album ? <Text style={styles.hint}>{song.album}</Text> : null}
      <View style={styles.actions}>
        <PillButton label={starting ? 'Wird gesucht …' : '▶ Abspielen'} variant="primary" disabled={starting} onPress={play} />
        <PillButton label="Zum Künstler" onPress={toArtist} />
        <PillButton label={favorite ? '♥ Favorit' : '♡ Favorit'} onPress={() => void toggleFavoriteItem(item)} />
        <PillButton label="Zu Playlist hinzufügen" onPress={() => playlistSheets.openAdd(item)} />
      </View>
      <Pressable onPress={onAgain} accessibilityRole="button" style={({ pressed }) => [styles.again, pressed && styles.pressed]}>
        <Text style={styles.hint}>Anderen Song erkennen</Text>
      </Pressable>
    </View>
  );
}

const PULSE = 150;
const useStyles = themedStyles(({ colors, corner }) => ({
  content: { paddingHorizontal: spacing.screen, paddingBottom: spacing.xxxl, flexGrow: 1 },
  center: { alignItems: 'center', gap: spacing.lg, paddingTop: spacing.xxxl },
  listLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.xs, paddingVertical: spacing.md },
  listLinkText: { color: colors.accentText, fontSize: fonts.size.md, fontWeight: fonts.weight.semibold },
  pressed: { opacity: 0.6 },
  title: { color: colors.text, fontSize: fonts.size.xl, fontWeight: fonts.weight.bold, textAlign: 'center' },
  artist: { color: colors.text, fontSize: fonts.size.lg, textAlign: 'center' },
  hint: { color: colors.textMuted, fontSize: fonts.size.body, textAlign: 'center' },
  bigIcon: { color: colors.textMuted },
  pulse: { width: PULSE * 1.5, height: PULSE * 1.5, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: PULSE, height: PULSE, borderRadius: radius.pill, backgroundColor: colors.accent },
  core: { width: PULSE, height: PULSE, borderRadius: radius.pill, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  cover: { width: 220, height: 220, borderRadius: corner(radius.lg) },
  coverEmpty: { backgroundColor: colors.card },
  actions: { alignSelf: 'stretch', gap: spacing.md, paddingTop: spacing.md },
  again: { paddingVertical: spacing.md },
}));
