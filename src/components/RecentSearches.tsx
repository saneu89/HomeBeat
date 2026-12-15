import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, ScrollView, Text, View } from 'react-native';

import type { RecentSearch } from '@/database/searchRepo';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';

interface Props {
  items: RecentSearch[];
  onSelect: (query: string) => void;
  onDelete: (key: string) => void;
  onClear: () => void;
}

/** „Letzte Suchen“ (Plan v9.0, A2): erscheint bei leerem Suchfeld, gleiches Aussehen wie die Vorschläge. */
export function RecentSearches({ items, onSelect, onDelete, onClear }: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <Text style={styles.headTitle} accessibilityRole="header">
          Letzte Suchen
        </Text>
        <Pressable onPress={onClear} accessibilityRole="button" hitSlop={8} style={({ pressed }) => pressed && styles.pressedText}>
          <Text style={styles.clear}>Alle löschen</Text>
        </Pressable>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" style={styles.scroll}>
        {items.map((r) => (
          <View key={r.key} style={styles.row}>
            <Pressable
              onPress={() => onSelect(r.query)}
              accessibilityRole="button"
              accessibilityLabel={`Suchen nach ${r.query}`}
              style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
              <Ionicons name="time-outline" size={16} color={colors.textMuted} />
              <Text style={styles.title} numberOfLines={1}>
                {r.query}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => onDelete(r.key)}
              accessibilityRole="button"
              accessibilityLabel={`${r.query} aus den letzten Suchen entfernen`}
              hitSlop={4}
              style={({ pressed }) => [styles.remove, pressed && styles.pressed]}>
              <Ionicons name="close" size={18} color={colors.textMuted} />
            </Pressable>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const useStyles = themedStyles(({ colors, shadows }) => ({
  box: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingVertical: spacing.sm,
    overflow: 'hidden',
    ...shadows.card,
    elevation: 12,
  },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  headTitle: { color: colors.text, fontSize: fonts.size.body, fontWeight: fonts.weight.bold },
  clear: { color: colors.accentText, fontSize: fonts.size.caption, fontWeight: fonts.weight.semibold },
  pressedText: { opacity: 0.6 },
  scroll: { maxHeight: 360 },
  row: { flexDirection: 'row', alignItems: 'center' },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44, paddingHorizontal: spacing.lg },
  pressed: { backgroundColor: colors.cardPressed },
  title: { flex: 1, color: colors.textMuted, fontSize: fonts.size.md },
  remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
}));
