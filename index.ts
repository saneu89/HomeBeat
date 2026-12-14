// Einstiegspunkt: Polyfills MÜSSEN vor allem anderen geladen werden (youtubei.js),
// dann die gespeicherte Akzentfarbe (vor jedem StyleSheet), danach die Wiedergabe-Sitzung (UI-frei)
// und zuletzt der Router mit der Oberfläche.
import './src/polyfills';
import './src/theme/applyAccent';
import './src/services/playbackSession';
import 'expo-router/entry';
