import { Text, View } from 'react-native';

import { themedStyles } from '@/theme/ThemeContext';
import { iconLayout } from '@/utils/playlistCover';

/** Symbol aus 1–3 Emojis in einem quadratischen Feld der Breite `box` (Playlist ohne Bild); `single` = Größe bei einem. */
export function EmojiIcon({ icon, box, single }: { icon: string; box: number; single: number }) {
  const styles = useStyles();
  const { parts, perRow, fontSize } = iconLayout(icon, box, single);
  if (parts.length === 1) return <Text style={[styles.emoji, { fontSize, lineHeight: Math.round(fontSize * 1.3) }]}>{icon}</Text>;
  return (
    <View style={[styles.grid, { width: perRow * fontSize * 1.3 }]} accessible accessibilityLabel={icon}>
      {parts.map((p, i) => (
        <Text key={i} style={[styles.emoji, { fontSize, lineHeight: Math.round(fontSize * 1.3), width: fontSize * 1.3 }]}>
          {p}
        </Text>
      ))}
    </View>
  );
}

const useStyles = themedStyles(() => ({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  emoji: { textAlign: 'center' },
}));
