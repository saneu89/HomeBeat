import { router } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { ReminderButton } from '@/components/ReminderButton';
import { Artwork } from '@/components/ui/Artwork';
import { EmojiIcon } from '@/components/ui/EmojiIcon';
import { PillButton } from '@/components/ui/PillButton';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { sectionTitle } from '@/services/home';
import type { HomeEntry, HomeSection } from '@/services/HomeService';
import { longPressMenu } from '@/services/playlistStore';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { TYPE_ICON } from '@/types/UnifiedItem';

const PREVIEW = 10;

/** Abschnitt der Startseite: Überschrift, „Alle anzeigen“, waagerechte Reihe mit Covern. */
export function HomeRow({ section }: { section: HomeSection }) {
  const styles = useStyles();
  return (
    <View>
      <SectionHeader
        title={sectionTitle(section.id)}
        right={<PillButton label="Alle anzeigen" onPress={() => router.push({ pathname: '/home/[id]', params: { id: section.id } })} />}
      />
      <FlatList
        horizontal
        data={section.entries.slice(0, PREVIEW)}
        keyExtractor={(e) => e.item.id}
        renderItem={({ item }) => <HomeCard entry={item} />}
        showsHorizontalScrollIndicator={false}
        // Bis an den Bildschirmrand, damit man sieht, dass es seitlich weitergeht.
        style={styles.row}
        contentContainerStyle={styles.rowContent}
        initialNumToRender={4}
      />
    </View>
  );
}

function HomeCard({ entry: { item, sub, progress, onPress, upcoming, remove } }: { entry: HomeEntry }) {
  const styles = useStyles();
  const { design } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={longPressMenu(item, remove)}
      accessibilityRole="button"
      accessibilityLabel={[item.title, sub, progress !== undefined ? `${Math.round(progress * 100)} Prozent gehört` : ''].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={[styles.cover, item.type === 'artist' && styles.round]}>
        <Artwork uri={item.artworkUrl} style={StyleSheet.absoluteFill} recyclingKey={item.artworkUrl} fallback={<EmojiIcon icon={item.icon ?? TYPE_ICON[item.type]} box={design.smallTiles ? 100 : 132} single={44} />} />
        {upcoming ? <ReminderButton release={upcoming} style={styles.bell} /> : null}
      </View>
      {progress !== undefined ? (
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${progress * 100}%` }]} />
        </View>
      ) : null}
      <Text style={styles.title} numberOfLines={1}>
        {item.title}
      </Text>
      <Text style={styles.sub} numberOfLines={2}>
        {sub}
      </Text>
    </Pressable>
  );
}

const useStyles = themedStyles(({ colors, corner, design }) => ({
  row: { marginHorizontal: -spacing.screen },
  rowContent: { paddingHorizontal: spacing.screen, gap: spacing.lg },
  card: { width: design.smallTiles ? 100 : 132, gap: spacing.xs },
  pressed: { opacity: 0.7 },
  cover: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: corner(radius.lg),
    backgroundColor: colors.iconTile,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  round: { borderRadius: radius.pill },
  bell: { position: 'absolute', right: spacing.sm, bottom: spacing.sm, padding: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.card },
  track: { height: 4, borderRadius: radius.pill, backgroundColor: colors.track, overflow: 'hidden' },
  fill: { height: 4, backgroundColor: colors.accent },
  title: { color: colors.text, fontSize: fonts.size.body, fontWeight: fonts.weight.semibold },
  sub: { color: colors.textMuted, fontSize: fonts.size.sm, lineHeight: 15 },
}));
