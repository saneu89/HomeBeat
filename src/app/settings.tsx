import Constants from 'expo-constants';
import { Text } from 'react-native';

import { ActionRow, Group, SettingsPage, useSettingsStyles } from '@/components/settings/SettingsKit';
import { ABOUT } from '@/config/about';

import { localMusicAvailable } from '@/services/localMusic';

import Devices from '../../modules/devices/index';

/** Einstellungen (Zahnrad oben rechts): Liste der Bereiche, jeder öffnet eine eigene Seite (Plan v9.0, A4). */
export default function SettingsScreen() {
  const settingsStyles = useSettingsStyles();
  const version = Constants.expoConfig?.version ?? '–';
  return (
    <SettingsPage
      title="Einstellungen"
      footer={
        <Text style={settingsStyles.footer}>
          HomeBeat {version} · © {ABOUT.copyrightYear} {ABOUT.developer}
        </Text>
      }>
      <Group>
        <ActionRow icon="musical-notes-outline" label="Wiedergabe & Sound" href="/settings/playback" />
        <ActionRow icon="color-palette-outline" label="Darstellung" href="/settings/appearance" />
        <ActionRow icon="download-outline" label="Downloads & Speicher" href="/settings/downloads" />
        <ActionRow icon="library-outline" label="Bibliothek" desc="Importieren, sichern, wiederherstellen" href="/settings/library" />
        {localMusicAvailable ? <ActionRow icon="phone-portrait-outline" label="Lokale Musik" href="/settings/local" /> : null}
        {Devices ? <ActionRow icon="car-outline" label="Auto & Geräte" desc="Android Auto, Bluetooth, Lautsprecher & TV" href="/settings/devices" /> : null}
        <ActionRow icon="lock-closed-outline" label="Privatsphäre" href="/settings/privacy" />
      </Group>
      <Group>
        <ActionRow icon="refresh-outline" label="Updates" href="/settings/updates" />
        <ActionRow icon="pulse-outline" label="Diagnose" href="/settings/diagnostics" />
        <ActionRow icon="information-circle-outline" label="Über HomeBeat" href="/settings/about" />
      </Group>
    </SettingsPage>
  );
}
