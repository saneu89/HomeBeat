import type { ReactElement, ReactNode } from 'react';
import { ScrollView, type RefreshControlProps } from 'react-native';

import { spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';

/** Scrollbarer Tab-Inhalt mit Seitenrand und Abständen wie in Vorschau v8. */
export function Screen({ children, refreshControl }: { children: ReactNode; refreshControl?: ReactElement<RefreshControlProps> }) {
  const styles = useStyles();
  return (
    <ScrollView
      style={styles.scroll}
      refreshControl={refreshControl}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  scroll: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, gap: 18 },
}));
