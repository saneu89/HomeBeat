import TrackPlayer from '@rntp/player';

import { AudioPlayerService } from './AudioPlayerService';
import { AutoService } from './AutoService';
import { loadErrorLog } from './errorLog';
import { startPlaybackStats } from './playbackStats';
import { noteStart } from './startLog';

/**
 * Wiedergabe-Sitzung von @rntp/player: läuft einmal beim Start, vor dem Router.
 * Listener, die hier registriert werden, laufen ohne Oberfläche weiter (Musik im Hintergrund,
 * App nur minimiert). Wird die App aus den „Zuletzt verwendet“-Apps entfernt, stoppt die Wiedergabe
 * (`taskRemovedBehavior: 'stop'` in AudioPlayerService.setup).
 * Wichtig: Diese Datei und alles, was sie importiert, darf keine UI-Komponenten laden.
 */
TrackPlayer.registerPlaybackSession(() => {
  // Nur Listener: Den Player richtet erst ein, wer ihn braucht. Sonst entstünde z. B. bei der
  // Update-Prüfung im Hintergrund eine leere Mediensitzung („HomeBeat wird ausgeführt“, v9.3 Block 2).
  AudioPlayerService.listen();
  AutoService.setup();
  void loadErrorLog();
  void startPlaybackStats(); // sendet abgeschlossene Tage (nur mit Zustimmung)
});

/** Die Oberfläche startet (aus index.ts): jetzt den Player einrichten. */
export function startUi() {
  void noteStart('Oberfläche');
  AudioPlayerService.setup('Oberfläche');
}
