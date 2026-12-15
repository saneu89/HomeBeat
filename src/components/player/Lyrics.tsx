import Ionicons from '@expo/vector-icons/Ionicons';
import { useProgress } from '@rntp/player';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Modal, PanResponder, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AudioPlayerService } from '@/services/AudioPlayerService';
import { activeLine, type LyricLine, type Lyrics } from '@/services/lyrics';
import { loadLyrics } from '@/services/LyricsService';
import { fonts, radius, sizes, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import type { UnifiedItem } from '@/types/UnifiedItem';

const NOT_SYNCED = 'Läuft nicht mit: Für diesen Song gibt es nur den einfachen Text.';

/** Liedtext zum laufenden Song; null = (noch) keiner da. */
export function useLyrics(item: UnifiedItem | undefined): Lyrics | null {
  const [loaded, setLoaded] = useState<{ id: string; lyrics: Lyrics | null }>();
  useEffect(() => {
    if (!item) return;
    let active = true;
    loadLyrics(item)
      .catch(() => null) // ohne Netz gibt es dann eben keinen Text
      .then((lyrics) => active && setLoaded({ id: item.id, lyrics }));
    return () => {
      active = false;
    };
  }, [item]);
  return loaded && loaded.id === item?.id ? loaded.lyrics : null;
}

/** Häufiger als die Fortschrittsleiste, sonst springt die Zeile spürbar zu spät. */
const useActiveLine = (lines: LyricLine[]) => activeLine(lines, useProgress(0.25).position);

/** Karte unter den Knöpfen: laufende und nächste Zeilen, antippen öffnet den ganzen Text. */
export function LyricsCard({ lyrics, onOpen }: { lyrics: Lyrics; onOpen: () => void }) {
  const styles = useStyles();
  const active = useActiveLine(lyrics.lines);
  const synced = lyrics.lines.length > 0;
  const from = Math.max(0, active);
  const preview = synced ? lyrics.lines.slice(from, from + 4).map((l) => l.text || '♪') : lyrics.plain.split('\n').filter(Boolean).slice(0, 4);
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel="Liedtext groß anzeigen"
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
      <Text style={styles.cardTitle}>Liedtext</Text>
      {preview.map((text, i) => (
        <Text key={from + i} style={[styles.cardLine, synced && active >= 0 && i === 0 && styles.active]} numberOfLines={1}>
          {text}
        </Text>
      ))}
      {synced ? null : <Text style={styles.hint}>{NOT_SYNCED}</Text>}
    </Pressable>
  );
}

/** So lange bleibt der Text stehen, nachdem man selbst geblättert hat. */
const PAUSE_AFTER_SCROLL_MS = 4000;

/** Ganzer Text; läuft mit, Zeile antippen springt dorthin. `large` = Vollbild. */
export function LyricsText({ lyrics, large = false }: { lyrics: Lyrics; large?: boolean }) {
  const styles = useStyles();
  const { reduceMotion } = useTheme();
  const active = useActiveLine(lyrics.lines);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const tops = useRef<number[]>([]);
  const height = useRef(0);
  const touchedAt = useRef(0);

  useEffect(() => {
    if (Date.now() - touchedAt.current < PAUSE_AFTER_SCROLL_MS) return;
    scroll.current?.scrollTo({ y: Math.max(0, (tops.current[active] ?? 0) - height.current * 0.35), animated: !reduceMotion });
  }, [active, reduceMotion]);

  const line = [styles.line, large && styles.lineLarge];
  return (
    <ScrollView
      ref={scroll}
      nestedScrollEnabled
      showsVerticalScrollIndicator={false}
      onLayout={(e) => {
        height.current = e.nativeEvent.layout.height;
      }}
      onScrollBeginDrag={() => {
        touchedAt.current = Date.now();
      }}
      contentContainerStyle={styles.text}>
      {lyrics.lines.length > 0 ? (
        lyrics.lines.map((l, i) => (
          <Pressable
            key={i}
            onLayout={(e) => {
              tops.current[i] = e.nativeEvent.layout.y;
            }}
            onPress={() => {
              touchedAt.current = 0;
              AudioPlayerService.seekTo(l.timeSec);
            }}
            accessibilityRole="button"
            accessibilityHint="Springt an diese Stelle">
            <Text style={[line, i === active && styles.active]}>{l.text || '♪'}</Text>
          </Pressable>
        ))
      ) : (
        <>
          <Text style={styles.hint}>{NOT_SYNCED}</Text>
          <Text style={[line, styles.plain]}>{lyrics.plain}</Text>
        </>
      )}
      <Text style={styles.hint}>Liedtext von LRCLIB</Text>
    </ScrollView>
  );
}

/** Liedtext im Vollbild; Kopfzeile nach unten wischen, Pfeil oder Zurück-Taste schließt. */
export function LyricsModal({ item, lyrics, visible, onClose }: { item: UnifiedItem; lyrics: Lyrics; visible: boolean; onClose: () => void }) {
  const { colors, reduceMotion } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const swipeDown = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => g.dy > 14 && g.dy > Math.abs(g.dx),
        onPanResponderRelease: (_, g) => {
          if (g.dy > 60) onClose();
        },
      }),
    [onClose],
  );
  return (
    <Modal visible={visible} animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={[styles.modal, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.head} {...swipeDown.panHandlers}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Liedtext schließen" hitSlop={8} style={styles.close}>
            <Ionicons name="chevron-down" size={sizes.icon} color={colors.textMuted} />
          </Pressable>
          <View style={styles.headTexts}>
            <Text style={styles.headTitle} numberOfLines={1}>
              {item.title}
            </Text>
            <Text style={styles.hint} numberOfLines={1}>
              {item.artist}
            </Text>
          </View>
        </View>
        <LyricsText lyrics={lyrics} large />
      </View>
    </Modal>
  );
}

const useStyles = themedStyles(({ colors, design, lyricsScale }) => ({
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, padding: spacing.xl, gap: spacing.sm },
  cardPressed: { backgroundColor: colors.cardPressed },
  cardTitle: {
    color: colors.accentTextSoft,
    fontSize: fonts.size.sm,
    fontWeight: fonts.weight.bold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  cardLine: { color: colors.textMuted, fontSize: fonts.size.lg, fontWeight: fonts.weight.semibold },
  active: { color: colors.accentText },
  hint: { color: colors.textMuted, fontSize: fonts.size.caption },
  text: { paddingHorizontal: spacing.screen, paddingVertical: spacing.xl, gap: spacing.lg },
  line: { color: colors.textMuted, fontSize: fonts.size.lg * lyricsScale, lineHeight: 24 * lyricsScale, fontWeight: fonts.weight.semibold, textAlign: design.lyricsAlign },
  lineLarge: { fontSize: 24 * lyricsScale, lineHeight: 32 * lyricsScale, fontWeight: fonts.weight.bold },
  plain: { color: colors.text },
  modal: { flex: 1, backgroundColor: colors.background },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, padding: spacing.screen, borderBottomWidth: 1, borderBottomColor: colors.border },
  headTexts: { flex: 1 },
  headTitle: { color: colors.text, fontSize: fonts.size.lg, fontWeight: fonts.weight.bold },
  close: {
    width: sizes.iconButton,
    height: sizes.iconButton,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
