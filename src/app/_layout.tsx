import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { PlaylistSheets } from '@/components/PlaylistSheets';
import { PoTokenWebView } from '@/components/PoTokenWebView';
import { Toast } from '@/components/Toast';
import { WhatsNewSheet } from '@/components/WhatsNew';
import { StateView } from '@/components/ui/StateView';
import { getDb } from '@/database/db';
import { DownloadService } from '@/services/DownloadService';
import { matchImports } from '@/services/importMatcher';
import { scanLocalMusic } from '@/services/localMusic';
import { initRemoteConfig } from '@/services/RemoteConfigService';
import { showVersionHintIfNeeded } from '@/services/UpdateService';
import { spacing } from '@/theme/theme';
import { AppThemeProvider, themedStyles, useTheme } from '@/theme/ThemeContext';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <AppThemeProvider>
      <App />
    </AppThemeProvider>
  );
}

function App() {
  const { colors } = useTheme();
  const styles = useStyles();
  const [state, setState] = useState<'loading' | 'ready' | { error: string }>('loading');
  /** Fern-Konfiguration geladen (oder gescheitert) → „Was ist neu“ kennt auch die Mitteilung `news`. */
  const [configReady, setConfigReady] = useState(false);

  const init = useCallback(() => {
    setState('loading');
    getDb()
      .then(() => {
        setState('ready');
        // Im Hintergrund, verzögert den Start nicht.
        void scanLocalMusic();
        DownloadService.init().catch(() => undefined);
        initRemoteConfig()
          .then(showVersionHintIfNeeded)
          .catch(() => undefined)
          .then(() => {
            setConfigReady(true);
            return matchImports();
          });
      })
      .catch((e: unknown) => setState({ error: e instanceof Error ? e.message : String(e) }))
      .finally(() => SplashScreen.hideAsync());
  }, []);

  useEffect(init, [init]);

  // Zurück in der App: Inzwischen können Musikdateien dazugekommen oder die Berechtigung erteilt worden sein.
  useEffect(() => {
    if (state !== 'ready') return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void scanLocalMusic();
    });
    return () => sub.remove();
  }, [state]);

  const navigationTheme = {
    ...DarkTheme,
    colors: {
      ...DarkTheme.colors,
      primary: colors.accent,
      background: colors.background,
      card: colors.background,
      text: colors.text,
      border: colors.border,
      notification: colors.accent,
    },
  };

  return (
    <SafeAreaProvider>
      <ThemeProvider value={navigationTheme}>
        <StatusBar style="light" />
        {state === 'ready' ? (
          <>
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="settings" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="player" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
            </Stack>
            {/* Playlist-Fenster: aus Suche, Listen und Player erreichbar. */}
            <PlaylistSheets />
            <WhatsNewSheet ready={configReady} />
          </>
        ) : state === 'loading' ? (
          <View style={styles.center} />
        ) : (
          <View style={styles.center}>
            <StateView kind="error" title="Datenbank konnte nicht geöffnet werden" message={state.error} onRetry={init} />
          </View>
        )}
        <Toast />
        <PoTokenWebView />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  center: { flex: 1, justifyContent: 'center', padding: spacing.screen, backgroundColor: colors.background },
}));
