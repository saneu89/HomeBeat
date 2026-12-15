import TrackPlayer from '@rntp/player';

import { AudioPlayerService } from './AudioPlayerService';
import { AutoService } from './AutoService';

/**
 * Wiedergabe-Sitzung von @rntp/player: läuft einmal beim Start, vor dem Router.
 * Listener, die hier registriert werden, laufen ohne Oberfläche weiter (Musik im Hintergrund,
 * App nur minimiert). Wird die App aus den „Zuletzt verwendet“-Apps entfernt, stoppt die Wiedergabe
 * (`taskRemovedBehavior: 'stop'` in AudioPlayerService.setup).
 * Wichtig: Diese Datei und alles, was sie importiert, darf keine UI-Komponenten laden.
 */
TrackPlayer.registerPlaybackSession(() => {
  AudioPlayerService.setup();
  AutoService.setup();
});
