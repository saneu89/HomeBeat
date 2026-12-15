import { useState } from 'react';
import { Text } from 'react-native';

import { Group, Row, SettingsPage, SwitchRow, useSettingsStyles } from '@/components/settings/SettingsKit';
import { loadPlaybackSettings, savePlaybackSettings, type PlaybackSettings } from '@/services/playbackSettings';
import { toast } from '@/services/toastStore';

import LocalMusic from '../../../modules/local-music/index';

/** Wiedergabe & Sound. Weitere Optionen (Überblenden, Equalizer …) kommen mit Phase 6 – erst, wenn sie echt wirken. */
export default function PlaybackSettingsScreen() {
  const settingsStyles = useSettingsStyles();
  const [settings, setSettings] = useState<PlaybackSettings>(loadPlaybackSettings);
  const [changed, setChanged] = useState(false);

  const set = (patch: Partial<PlaybackSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    setChanged(true);
    savePlaybackSettings(next).catch((e: unknown) => toast.show(`Speichern fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`, 4000));
  };

  return (
    <SettingsPage title="Wiedergabe & Sound">
      <Group>
        {/* Ohne das Modul (ältere APK) gäbe es keine Anruf-Erkennung – dann lieber gar nicht anbieten. */}
        {LocalMusic ? (
          <SwitchRow
            label="Weiterspielen, wenn andere Apps Ton abspielen"
            desc="Zum Beispiel beim Schauen von TikTok oder Instagram. Stell dort den Ton aus, sonst laufen beide gleichzeitig. Bei Anrufen pausiert die Musik trotzdem."
            value={settings.mixWithOthers}
            onChange={(mixWithOthers) => set({ mixWithOthers })}
          />
        ) : (
          <Row desc="Diese App-Version kann noch nicht neben anderen Apps weiterspielen." />
        )}
        {changed ? (
          <Row>
            <Text style={settingsStyles.desc}>Wirkt ab dem nächsten Start der App.</Text>
          </Row>
        ) : null}
      </Group>
    </SettingsPage>
  );
}
