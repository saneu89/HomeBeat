import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Artwork } from '@/components/ui/Artwork';
import type { RecentSearch } from '@/database/searchRepo';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { TYPE_ICON, TYPE_LABEL } from '@/types/UnifiedItem';

interface Props {
  items: RecentSearch[];
  onSelect: (search: RecentSearch) => void;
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
        {items.map((r) => {
          const sub = r.item ? [TYPE_LABEL[r.item.type], r.item.artist].filter(Boolean).join(' · ') : 'Suche';
          return (
          <View key={r.key} style={styles.row}>
            <Pressable
              onPress={() => onSelect(r)}
              accessibilityRole="button"
              accessibilityLabel={r.item ? `${r.query}, ${sub}` : `Suchen nach ${r.query}`}
              style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
              <View style={[styles.iconBox, r.item?.type === 'artist' && styles.round]}>
                {r.item ? (
                  <Artwork
                    uri={r.item.artworkUrl}
                    style={StyleSheet.absoluteFill}
                    recyclingKey={r.key}
                    fallback={<Text style={styles.emoji}>{TYPE_ICON[r.item.type]}</Text>}
                  />
                ) : (
                  <Ionicons name="time-outline" size={16} color={colors.textMuted} />
                )}
              </View>
              <View style={styles.texts}>
                <Text style={styles.title} numberOfLines={1}>
                  {r.query}
                </Text>
                <Text style={styles.sub} numberOfLines={1}>
                  {sub}
                </Text>
              </View>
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
          );
        })}
      </ScrollView>
    </View>
  );
}

const useStyles = themedStyles(({ colors, shadows, corner }) => ({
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
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48, paddingVertical: 6, paddingHorizontal: spacing.lg },
  pressed: { backgroundColor: colors.cardPressed },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: corner(radius.sm),
    backgroundColor: colors.field,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  round: { borderRadius: radius.pill },
  emoji: { fontSize: fonts.size.md },
  texts: { flex: 1, minWidth: 0 },
  title: { color: colors.text, fontSize: fonts.size.md },
  sub: { color: colors.textMuted, fontSize: fonts.size.sm },
  remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
}));
