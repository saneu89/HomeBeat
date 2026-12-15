import TrackPlayer from '@rntp/player';
import * as Notifications from 'expo-notifications';
import * as Updates from 'expo-updates';
import { useEffect, useState } from 'react';
import { Linking } from 'react-native';

import { ConfirmDialog } from '@/components/ui/Sheet';
import { askForNotifications, type NoticeData } from '@/services/notifications';
import { openArtistByName } from '@/services/SuggestionService';
import { toast } from '@/services/toastStore';
import { scheduleUpdateCheck, shouldAskForNotices } from '@/services/updateNotice';

function open(data: NoticeData, updatePending: boolean): unknown {
  switch (data.kind) {
    case 'apk':
      return Linking.openURL(data.url);
    case 'release':
      return openArtistByName(data.artist);
    case 'update':
      // Nach einem Neustart der App ist es schon aktiv. Läuft sie noch von vorhin, jetzt neu laden – nie mitten im Song.
      if (!updatePending) return;
      if (TrackPlayer.isPlaying()) return toast.show('Update bereit. Es wird aktiv, wenn du HomeBeat das nächste Mal startest.', 4000);
      return Updates.reloadAsync();
  }
}

/** Antippen einer Mitteilung und die einmalige Frage nach der Erlaubnis (liegt im RootLayout). */
export function NotificationTaps() {
  const response = Notifications.useLastNotificationResponse();
  const { isUpdatePending } = Updates.useUpdates();
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    scheduleUpdateCheck().catch(() => undefined);
    shouldAskForNotices().then(setAsking, () => undefined);
  }, []);

  useEffect(() => {
    if (response?.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    // Zuerst löschen, sonst käme nach dem Neuladen dasselbe Antippen noch einmal.
    Notifications.clearLastNotificationResponse();
    const data = response.notification.request.content.data as unknown as NoticeData;
    Promise.resolve(open(data, isUpdatePending)).catch(() => toast.show('Konnte nicht geöffnet werden.'));
  }, [response, isUpdatePending]);

  return (
    <ConfirmDialog
      visible={asking}
      title="Bei Updates Bescheid sagen?"
      message="Es gibt etwas Neues für HomeBeat. Soll dir HomeBeat künftig eine Mitteilung schicken? Das kannst du unter Einstellungen → Updates ändern."
      okLabel="Ja, gern"
      onOk={() => {
        setAsking(false);
        askForNotifications().catch(() => undefined);
      }}
      onCancel={() => setAsking(false)}
    />
  );
}
