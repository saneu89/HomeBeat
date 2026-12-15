import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { highlight, type Suggestion } from '@/services/suggestions';
import { longPressMenu } from '@/services/playlistStore';
import { Artwork } from '@/components/ui/Artwork';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';

const KIND_LABEL: Partial<Record<string, string>> = { artist: 'Künstler', track: 'Song', album: 'Album' };

/** Eingegebenen Teil hervorheben (Master-Prompt v8.8). */
function Highlighted({ text, query, style }: { text: string; query: string; style: object }) {
  const styles = useStyles();
  return (
    <Text style={style} numberOfLines={1}>
      {highlight(text, query).map((p, i) => (
        <Text key={i} style={p.hit ? styles.hit : undefined}>
          {p.text}
        </Text>
      ))}
    </Text>
  );
}

/** Aufklappendes Vorschlagsfenster direkt unter der Suchleiste. */
export function SuggestionDropdown({
  query,
  suggestions,
  onSelect,
}: {
  query: string;
  suggestions: Suggestion[];
  onSelect: (s: Suggestion) => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.box} accessibilityRole="list">
      {suggestions.map((s) => {
        if (s.kind === 'text') {
          return (
            <Pressable
              key={`t:${s.text}`}
              onPress={() => onSelect(s)}
              accessibilityRole="button"
              accessibilityLabel={`Suchen nach ${s.text}`}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
              <View style={styles.iconBox}>
                <Ionicons name="search" size={16} color={colors.textMuted} />
              </View>
              <Highlighted text={s.text} query={query} style={styles.title} />
            </Pressable>
          );
        }
        const { item } = s;
        const round = item.type === 'artist';
        const sub = [KIND_LABEL[item.type], item.type === 'artist' ? '' : item.artist].filter(Boolean).join(' • ');
        return (
          <Pressable
            key={item.id}
            onPress={() => onSelect(s)}
            onLongPress={longPressMenu(item)}
            accessibilityRole="button"
            accessibilityLabel={`${item.title}, ${sub}`}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <View style={[styles.iconBox, round && styles.round]}>
              <Artwork
                uri={item.artworkUrl}
                style={StyleSheet.absoluteFill}
                recyclingKey={item.artworkUrl}
                fallback={<Ionicons name={round ? 'person' : item.type === 'album' ? 'disc' : 'musical-note'} size={16} color={colors.textMuted} />}
              />
            </View>
            <View style={styles.texts}>
              <Highlighted text={item.title} query={query} style={styles.title} />
              <Text style={styles.sub} numberOfLines={1}>
                {sub}
              </Text>
            </View>
          </Pressable>
        );
      })}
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
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 7, paddingHorizontal: spacing.lg, minHeight: 48 },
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
  texts: { flex: 1, minWidth: 0 },
  title: { flex: 1, color: colors.textMuted, fontSize: fonts.size.md },
  hit: { color: colors.text, fontWeight: fonts.weight.bold },
  sub: { color: colors.textMuted, fontSize: fonts.size.sm },
}));
