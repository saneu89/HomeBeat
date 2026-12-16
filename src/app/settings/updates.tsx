import Constants from 'expo-constants';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Platform, Text } from 'react-native';

import { ActionRow, Group, Row, SettingsPage, SwitchRow, useSettingsStyles } from '@/components/settings/SettingsKit';
import { PillButton } from '@/components/ui/PillButton';
import { compareVersions } from '@/config/remote';
import { versionLines } from '@/services/DiagnosticsService';
import { notificationsAllowed } from '@/services/notifications';
import { refreshRemoteConfig, remoteConfig } from '@/services/RemoteConfigService';
import { toast } from '@/services/toastStore';
import { setUpdateNotices, updateNoticesOn } from '@/services/updateNotice';
import { checkForUpdateNow, IOS_INSTALL_HINT } from '@/services/UpdateService';
import { errorText } from '@/utils/errorText';

/** Updates: installierte Version, aktives Update, Fern-Konfiguration, „Jetzt nach Updates suchen“, Änderungsverlauf. */
export default function UpdatesScreen() {
  const settingsStyles = useSettingsStyles();
  const version = Constants.expoConfig?.version ?? '–';
  const [info, setInfo] = useState(versionLines);
  const [message, setMessage] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [app, setApp] = useState(() => remoteConfig().app);

  const [notices, setNotices] = useState(true);
  const [allowed, setAllowed] = useState(true);

  const loadNotices = useCallback(() => {
    updateNoticesOn().then(setNotices, () => undefined);
    notificationsAllowed().then(setAllowed, () => undefined);
  }, []);
  // Auch nach der Rückkehr aus den Android-Einstellungen.
  useEffect(() => {
    loadNotices();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && loadNotices());
    return () => sub.remove();
  }, [loadNotices]);
  const changeNotices = (on: boolean) => {
    setNotices(on);
    setUpdateNotices(on)
      .catch((e: unknown) => toast.show(`Speichern fehlgeschlagen: ${errorText(e)}`, 4000))
      .finally(loadNotices);
  };

  const check = async () => {
    setChecking(true);
    setMessage(null);
    try {
      const [msg] = await Promise.all([checkForUpdateNow(), refreshRemoteConfig()]);
      setMessage(msg);
    } catch (e) {
      setMessage(`Suche nach Updates fehlgeschlagen: ${errorText(e)}`);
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
            {Platform.OS === 'ios' ? (
              <Text style={settingsStyles.desc}>{IOS_INSTALL_HINT}</Text>
            ) : (
              <PillButton label="Herunterladen" variant="primary" onPress={() => Linking.openURL(newApk.downloadUrl)} />
            )}
          </Row>
        ) : null}
      </Group>
      {Platform.OS === 'ios' ? null : (
        <Group title="Mitteilungen">
          <SwitchRow
            label="Bei Updates benachrichtigen"
            desc="Einmal am Tag prüfen und Bescheid sagen. Android legt den genauen Zeitpunkt fest, meist zwischen 6 und 8 Uhr."
            value={notices}
            onChange={changeNotices}
          />
          {notices && !allowed ? (
            <Row desc="Android lässt HomeBeat noch keine Mitteilungen zeigen.">
              <PillButton label="Android-Einstellungen öffnen" onPress={() => void Linking.openSettings()} />
            </Row>
          ) : null}
        </Group>
      )}
      <Group>
        <ActionRow label="Änderungsverlauf" desc="Was sich in jeder Version geändert hat" href="/settings/changelog" />
      </Group>
    </SettingsPage>
  );
}
