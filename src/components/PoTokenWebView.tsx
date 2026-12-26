import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { handlePoTokenMessage, PO_TOKEN_HTML, PO_TOKEN_USER_AGENT, registerPoTokenWebView } from '@/providers/youtube/poToken';
import { warmUpYouTube } from '@/providers/youtube/streams';

/**
 * Unsichtbare WebView für die PO-Token-Erzeugung (BotGuard braucht eine Browser-Umgebung).
 * Einstellungen wie NewPipe: Desktop-Chrome-UA (unter iOS die echte Kennung der WebView), HTML mit Ursprung youtube.com, keine eigenen Netzabrufe
 * (Challenge und GenerateIT holt poToken.ts), Safe Browsing aus (Config-Plugin plugins/withWebViewSafeBrowsingOff.js).
 */
export function PoTokenWebView() {
  const ref = useRef<WebView<object>>(null);
  // Neuer key = neue WebView; poToken.ts fordert das für jeden neuen Minter an.
  const [generation, setGeneration] = useState(0);
  useEffect(() => () => registerPoTokenWebView(null), []);

  return (
    <View style={styles.hidden} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <WebView<object>
        key={generation}
        ref={ref}
        source={{ html: PO_TOKEN_HTML, baseUrl: 'https://www.youtube.com' }}
        originWhitelist={['*']}
        userAgent={Platform.OS === 'ios' ? undefined : PO_TOKEN_USER_AGENT}
        onLoadEnd={() => {
          registerPoTokenWebView(
            (js) => ref.current?.injectJavaScript(js),
            () => setGeneration((g) => g + 1),
          );
          warmUpYouTube();
        }}
        onMessage={(e) => handlePoTokenMessage(e.nativeEvent.data)}
        onContentProcessDidTerminate={() => registerPoTokenWebView(null)}
        onRenderProcessGone={() => registerPoTokenWebView(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, left: -10, top: -10 },
});
