import { Text, View } from 'react-native';

import { PillButton } from '@/components/ui/PillButton';
import { contrastIssues, fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';

import { useSaveDesign } from './useSaveDesign';

/** Hinweise auf schwer Lesbares mit Knopf zum Beheben (entsteht z. B. beim Wechsel zwischen Hell und Dunkel). */
export function DesignWarnings() {
  const styles = useStyles();
  const issues = contrastIssues(useTheme());
  const save = useSaveDesign();
  return issues.map((issue) => (
    <View key={issue.message} style={styles.box}>
      <Text style={styles.text}>⚠ {issue.message}</Text>
      <PillButton label={issue.fixLabel} variant="primary" onPress={() => save(issue.fix)} />
    </View>
  ));
}

const useStyles = themedStyles(({ colors }) => ({
  box: { gap: spacing.md, alignItems: 'flex-start', padding: spacing.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.warning, backgroundColor: colors.card },
  text: { color: colors.warning, fontSize: fonts.size.body },
}));
