import { router, usePathname } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { AppHeader } from '@/components/AppHeader';
import { Backdrop } from '@/components/Backdrop';
import { TabBar } from '@/components/TabBar';
import { setSetting } from '@/database/settingsRepo';
import { readSettingSync } from '@/database/settingsSync';
import { START_TABS } from '@/theme/design';
import { useTheme } from '@/theme/ThemeContext';

/** Für Kopf, Mini-Player und Tab-Leiste; die Seiten selbst fängt das RootLayout ab. */
export { CrashScreen as ErrorBoundary } from '@/components/CrashScreen';

const LAST_TAB = 'lastTab';
let opened = false;

export default function TabsLayout() {
  const { colors, design } = useTheme();
  const path = usePathname();

  // Mit dem gewählten Tab öffnen (Einstellungen → Darstellung), nur einmal je App-Start.
  useEffect(() => {
    if (opened) return;
    opened = true;
    const tab = START_TABS.find((t) => t === (design.startTab === 'last' ? readSettingSync(LAST_TAB) : design.startTab));
    if (tab && tab !== 'index') router.navigate(`/${tab}`);
  }, [design.startTab]);

  const tab = START_TABS.find((t) => path === (t === 'index' ? '/' : `/${t}`));
  /** Sichtbarer Tab; bleibt stehen, solange Player oder Einstellungen darüber liegen. */
  const [current, setCurrent] = useState(tab ?? 'index');
  if (tab && tab !== current) setCurrent(tab);
  useEffect(() => {
    if (tab) void setSetting(LAST_TAB, tab).catch(() => undefined);
  }, [tab]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Backdrop area={current === 'index' ? 'home' : 'other'} />
      <Tabs
        tabBar={(props) => <TabBar {...props} />}
        screenOptions={({ route }) => ({
          header: () => <AppHeader />,
          // Durchsichtig wegen des Hintergrundbilds, deshalb die übrigen Tabs ausblenden.
          sceneStyle: { backgroundColor: colors.transparent, display: route.name === current ? 'flex' : 'none' },
        })}>
        <Tabs.Screen name="index" options={{ title: 'Start' }} />
        <Tabs.Screen name="search" options={{ title: 'Suche' }} />
        <Tabs.Screen name="radio" options={{ title: 'Radio' }} />
        <Tabs.Screen name="library" options={{ title: 'Bibliothek' }} />
      </Tabs>
    </View>
  );
}
