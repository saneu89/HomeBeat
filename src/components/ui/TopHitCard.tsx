import { Pressable, StyleSheet, Text, View } from 'react-native';

import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';
import type { UnifiedItem } from '@/types/UnifiedItem';

import { Artwork } from './Artwork';
import { SourceBadge } from './SourceBadge';

const SIZE = 84;

/** Großer Top-Treffer über der Trefferliste: Künstler (rundes Bild) oder Song. */
export function TopHitCard({
  item,
  badge,
  label,
  onPress,
  onLongPress,
}: {
  item: UnifiedItem;
  badge?: string;
  label: string;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  const styles = useStyles();
  const artist = item.type === 'artist';
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={`Top-Treffer: ${label} ${item.title}${item.artist ? ` von ${item.artist}` : ''}`}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={[styles.art, artist && styles.round]}>
        <Artwork uri={item.artworkUrl} style={StyleSheet.absoluteFill} fallback={<Text style={styles.emoji}>{artist ? '🎤' : '🎵'}</Text>} />
      </View>
      <View style={styles.texts}>
        <Text style={styles.kicker}>Top-Treffer</Text>
        <Text style={styles.title} numberOfLines={2}>
          {item.title}
        </Text>
        <View style={styles.subRow}>
          {badge ? <SourceBadge label={badge} /> : null}
          <Text style={styles.sub} numberOfLines={1}>
            {[label, item.artist].filter(Boolean).join(' • ')}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const useStyles = themedStyles(({ colors, shadows, corner }) => ({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg + 2,
    padding: spacing.lg + 2,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    borderRadius: radius.xl,
    ...shadows.card,
  },
  pressed: { backgroundColor: colors.cardPressed },
  art: {
    width: SIZE,
    height: SIZE,
    borderRadius: corner(radius.tile),
    backgroundColor: colors.iconTile,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  round: { borderRadius: radius.pill },
  emoji: { fontSize: 34 },
  texts: { flex: 1, gap: spacing.xs },
  kicker: {
    color: colors.accentTextSoft,
    fontSize: fonts.size.sm,
    fontWeight: fonts.weight.bold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  title: { color: colors.text, fontSize: fonts.size.xl, fontWeight: fonts.weight.heavy },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  sub: { flex: 1, color: colors.textMuted, fontSize: fonts.size.caption },
}));
