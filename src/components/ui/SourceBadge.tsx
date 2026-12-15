import { Text } from 'react-native';

import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';

/** Kleines Quellen-Kürzel (YT, SC, JAM, ARC, OFFLINE …) – nur zur Information. */
export function SourceBadge({ label }: { label: string }) {
  const styles = useStyles();
  return <Text style={styles.badge}>{label}</Text>;
}

const useStyles = themedStyles(({ colors }) => ({
  badge: {
    fontSize: fonts.size.badge,
    fontWeight: fonts.weight.bold,
    letterSpacing: 0.4,
    color: colors.textMuted,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xs,
    marginRight: spacing.xs,
    overflow: 'hidden',
  },
}));
