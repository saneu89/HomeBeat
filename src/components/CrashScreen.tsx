import { router, type ErrorBoundaryProps } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PillButton } from '@/components/ui/PillButton';
import { StateView } from '@/components/ui/StateView';
import { logPlaybackError } from '@/services/errorLog';
import { reportCrash } from '@/services/observe';
import { spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';
import { withoutToken } from '@/utils/redact';

/** Statt eines abgestürzten Bildschirms; Musik und übrige App laufen weiter. Der Fehler steht danach in der Diagnose. */
export function CrashScreen({ error, retry }: ErrorBoundaryProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    const stack = error.stack?.split('\n').slice(0, 8).map(withoutToken) ?? [];
    logPlaybackError({ song: 'Bildschirm abgestürzt', message: withoutToken(error.message), details: stack });
    reportCrash(error);
  }, [error]);
  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      <StateView kind="error" title="Hier ist etwas schiefgelaufen" message="Deine Musik und deine Playlists sind nicht betroffen." onRetry={() => void retry()} />
      <PillButton label="Zur Startseite" onPress={() => router.dismissTo('/')} />
    </View>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  page: { flex: 1, justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.screen, backgroundColor: colors.background },
}));
