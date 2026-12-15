// Einstiegspunkt: Polyfills MÜSSEN vor allem anderen geladen werden (youtubei.js),
// danach die Wiedergabe-Sitzung und die Update-Prüfung im Hintergrund (beide UI-frei) und zuletzt der Router mit der Oberfläche.
import '@expo/metro-runtime';
import './src/polyfills';
import './src/services/playbackSession';
import './src/services/updateNotice';

import { AppRegistry, Platform } from 'react-native';

if (Platform.OS === 'android') {
  // Android Auto startet die App auch ohne Bildschirm. Die Oberfläche lädt deshalb erst, wenn Android sie wirklich zeigt:
  // `expo-router/entry` meldet sich dabei unter demselben Namen „main“ an und wird gleich gestartet.
  AppRegistry.registerRunnable('main', (parameters, displayMode) => {
    require('expo-router/entry');
    AppRegistry.getRunnable('main')?.(parameters, displayMode);
  });
} else {
  require('expo-router/entry');
}
