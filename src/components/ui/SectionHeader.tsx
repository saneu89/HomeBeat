import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { fonts, radius, sizes, spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';

export function SectionHeader({ title, right }: { title: string; right?: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <View style={styles.titleRow}>
        <View style={styles.bar} />
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
      </View>
      {right}
    </View>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  titleRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7 },
  bar: { ...sizes.sectionBar, backgroundColor: colors.accent, borderRadius: radius.pill },
  title: { flexShrink: 1, color: colors.text, fontSize: fonts.size.lg, fontWeight: fonts.weight.bold },
}));
