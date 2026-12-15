import Ionicons from '@expo/vector-icons/Ionicons';
import { Text, View } from 'react-native';

import { fonts, radius, spacing, tileColors } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';

/** Live-Vorschau der Darstellung: Kachel, Liste und Player im Kleinen, mit dem echten Design gezeichnet. */
export function DesignPreview() {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.box} accessible accessibilityLabel="Vorschau des Designs">
      <View style={styles.top}>
        <View style={styles.tile}>
          <Text style={styles.tileTitle}>Charts</Text>
          <Ionicons name="play" size={14} color={tileColors.text} />
        </View>
        <View style={styles.list}>
          {['Erster Song', 'Zweiter Song'].map((title) => (
            <View key={title} style={styles.row}>
              <View style={styles.cover}>
                <Ionicons name="musical-note" size={12} color={colors.accentText} />
              </View>
              <View style={styles.fill}>
                <Text style={styles.title} numberOfLines={1}>
                  {title}
                </Text>
                <Text style={styles.sub} numberOfLines={1}>
                  Künstler
                </Text>
              </View>
              <Text style={styles.sub}>3:24</Text>
            </View>
          ))}
        </View>
      </View>
      <View style={styles.player}>
        <View style={styles.cover}>
          <Ionicons name="musical-note" size={12} color={colors.accentText} />
        </View>
        <View style={styles.fill}>
          <Text style={styles.title} numberOfLines={1}>
            Läuft gerade
          </Text>
          <View style={styles.track}>
            <View style={styles.progress} />
          </View>
        </View>
        <Ionicons name="heart" size={16} color={colors.accentText} />
        <View style={styles.play}>
          <Ionicons name="pause" size={13} color={colors.onAccent} />
        </View>
      </View>
    </View>
  );
}

const useStyles = themedStyles(({ colors, corner, design }) => ({
  box: {
    margin: spacing.screen,
    marginBottom: spacing.md,
    padding: spacing.lg,
    gap: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.background,
  },
  top: { flexDirection: 'row', gap: spacing.md },
  tile: {
    width: design.smallTiles ? 68 : 92,
    borderRadius: radius.md,
    padding: spacing.md,
    justifyContent: 'space-between',
    backgroundColor: tileColors.blue,
  },
  tileTitle: { color: tileColors.text, fontSize: fonts.size.caption, fontWeight: fonts.weight.bold },
  list: { flex: 1, gap: spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: design.compact ? 2 : 5,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  cover: { width: 24, height: 24, borderRadius: corner(radius.sm + 2), backgroundColor: colors.iconTile, alignItems: 'center', justifyContent: 'center' },
  fill: { flex: 1, minWidth: 0 },
  title: { color: colors.text, fontSize: fonts.size.caption, fontWeight: fonts.weight.semibold },
  sub: { color: colors.textMuted, fontSize: fonts.size.xs },
  player: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.miniPlayer,
  },
  track: { height: 3, marginTop: 4, borderRadius: radius.pill, backgroundColor: colors.track, overflow: 'hidden' },
  progress: { width: '45%', height: 3, backgroundColor: colors.accent },
  play: { width: 24, height: 24, borderRadius: radius.pill, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
}));
