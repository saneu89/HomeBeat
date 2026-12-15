import { Pressable, Text } from 'react-native';

import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';

interface Props {
  label: string;
  active?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
}

export function Chip({ label, active, onPress, accessibilityLabel }: Props) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={spacing.xs}
      accessibilityState={{ selected: !!active }}
      style={[styles.chip, active && styles.active]}>
      <Text style={[styles.label, active && styles.labelActive]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  chip: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingVertical: 5,
    paddingHorizontal: 11,
  },
  active: { backgroundColor: colors.accent, borderColor: colors.accent },
  label: { color: colors.textMuted, fontSize: fonts.size.caption },
  labelActive: { color: colors.onAccent, fontWeight: fonts.weight.semibold },
}));
