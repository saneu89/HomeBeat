import Constants from 'expo-constants';
import { useState } from 'react';
import { Linking, Text } from 'react-native';

import { ActionRow, Group, Row, SettingsPage, useSettingsStyles } from '@/components/settings/SettingsKit';
import { PillButton } from '@/components/ui/PillButton';
import { compareVersions } from '@/config/remote';
import { versionLines } from '@/services/DiagnosticsService';
import { refreshRemoteConfig, remoteConfig } from '@/services/RemoteConfigService';
import { checkForUpdateNow } from '@/services/UpdateService';

/** Updates: installierte Version, aktives Update, Fern-Konfiguration, „Jetzt nach Updates suchen“, Änderungsverlauf. */
export default function UpdatesScreen() {
  const settingsStyles = useSettingsStyles();
  const version = Constants.expoConfig?.version ?? '–';
  const [info, setInfo] = useState(versionLines);
  const [message, setMessage] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [app, setApp] = useState(() => remoteConfig().app);

  const check = async () => {
    setChecking(true);
    setMessage(null);
    try {
      const [msg] = await Promise.all([checkForUpdateNow(), refreshRemoteConfig()]);
      setMessage(msg);
    } catch (e) {
      setMessage(`Suche nach Updates fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setInfo(versionLines());
      setApp(remoteConfig().app);
      setChecking(false);
    }
  };

  const newApk = app && compareVersions(version, app.latestVersion) < 0 ? app : null;
  return (
    <SettingsPage title="Updates">
      <Group>
        <Row label="Installierte Version" value={version}>
          <Text style={settingsStyles.report} selectable>
            {info.join('\n')}
          </Text>
          <PillButton label={checking ? 'Suche …' : 'Jetzt nach Updates suchen'} onPress={check} disabled={checking} />
          {message ? <Text style={settingsStyles.desc}>{message}</Text> : null}
        </Row>
        {newApk ? (
          <Row label="Neue App-Version" value={newApk.latestVersion} desc={newApk.message ?? 'Diese Version muss neu installiert werden.'}>
            <PillButton label="Herunterladen" variant="primary" onPress={() => Linking.openURL(newApk.downloadUrl)} />
          </Row>
        ) : null}
      </Group>
      <Group>
        <ActionRow label="Änderungsverlauf" desc="Was sich in jeder Version geändert hat" href="/settings/changelog" />
      </Group>
    </SettingsPage>
  );
}
