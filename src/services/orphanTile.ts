import TrackPlayer from '@rntp/player';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { AudioPlayerService } from './AudioPlayerService';
import { noteTileRemoved } from './startLog';

/**
 * Verwaiste Wiedergabe-Kachel „HomeBeat wird ausgeführt“ (0.7.1): Beim Wegwischen sendet Media3 die Benachrichtigung
 * noch einmal leer und beendet den Dienst; Android beendet den Prozess, bevor sie gelöscht ist. Ein neuer Dienst kennt
 * sie nicht und löscht sie nie. 1001 ohne Tag = Kennung von Media3; fremde Benachrichtigungen löscht expo-notifications
 * über diese Adresse (ExpoPresentationDelegate.parseNotificationIdentifier). UI-frei, läuft auch in der Hintergrundprüfung.
 */
export const ORPHAN_TILE = 'expo-notifications://foreign_notifications?id=1001';

/** Nur wenn in diesem Prozess kein Player läuft und die Kachel keinen Titel hat – eine echte hat immer einen. */
export async function removeOrphanTile(): Promise<boolean> {
  const busy = () => AudioPlayerService.hasPlayer() || TrackPlayer.isPlaying();
  if (Platform.OS !== 'android' || busy()) return false;
  try {
    const tile = (await Notifications.getPresentedNotificationsAsync()).find((n) => n.request.identifier === ORPHAN_TILE);
    if (!tile || tile.request.content.title || busy()) return false;
    await Notifications.dismissNotificationAsync(ORPHAN_TILE);
    void noteTileRemoved();
    return true;
  } catch {
    return false;
  }
}
