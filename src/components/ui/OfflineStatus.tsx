import Ionicons from '@expo/vector-icons/Ionicons';
import { Text, View } from 'react-native';

import { fonts } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { offlineText, type OfflineCounts } from '@/utils/offlineText';

export { offlineText, type OfflineCounts };

/**
 * Pfeil im Kreis vor der Songzahl: grün gefüllt = alles offline, rot als Umriss = nicht (vollständig) offline.
 * Kein Zeichen ohne herunterladbare Songs (leer, nur eigene Dateien).
 */
export function OfflineIcon({ total, done }: OfflineCounts) {
  const { colors } = useTheme();
  const styles = useStyles();
  if (total === 0) return null;
  const complete = done === total;
  return (
    <View style={styles.wrap} accessible accessibilityLabel={complete ? 'offline verfügbar' : 'nicht offline'}>
      <Ionicons name={complete ? 'arrow-down-circle' : 'arrow-down-circle-outline'} size={15} color={complete ? colors.success : colors.danger} />
    </View>
  );
}

/** Für Seiten ohne TrackCard: Zeichen, Songzahl und Zusatztext in einer Zeile. */
export function OfflineLine({ counts, children }: { counts: OfflineCounts; children: string }) {
  const styles = useStyles();
  const extra = offlineText(counts);
  return (
    <View style={styles.line}>
      <OfflineIcon {...counts} />
      <Text style={styles.text}>{[children, extra].filter(Boolean).join(' • ')}</Text>
    </View>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  wrap: { marginRight: 4 },
  line: { flexDirection: 'row', alignItems: 'center' },
  text: { color: colors.textMuted, fontSize: fonts.size.caption },
}));
