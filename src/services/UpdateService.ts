import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { Alert, Linking, Platform } from 'react-native';

import { compareVersions } from '@/config/remote';
import { getSetting, setSetting } from '@/database/settingsRepo';

import { remoteConfig } from './RemoteConfigService';

/**
 * EAS Update (Master-Prompt v8.7). Das automatische Verhalten von expo-updates reicht für den Start:
 * `checkAutomatically: ON_LOAD` + `fallbackToCacheTimeout: 0` (Standard) prüfen beim Start im
 * Hintergrund, laden herunter und aktivieren beim nächsten Start – nie mitten in der Wiedergabe.
 * Ein abstürzendes Update fällt automatisch auf die vorherige Fassung zurück.
 */

/** Zeilen für die Diagnose. */
export function updateInfo(): string[] {
  const date = Updates.createdAt ? Updates.createdAt.toLocaleString('de-DE') : '–';
  return [
    `App-Version: ${Constants.expoConfig?.version ?? '–'} (Laufzeit ${Updates.runtimeVersion || '–'})`,
    `Update: ${Updates.isEnabled ? (Updates.isEmbeddedLaunch ? 'eingebaute Fassung' : (Updates.updateId ?? '–')) : 'aus (Entwicklungsversion)'}`,
    `Update-Datum: ${date}`,
    `Kanal: ${Updates.channel || '–'}`,
  ];
}

/** „Jetzt nach Updates suchen“: lädt ein vorhandenes Update, aktiviert wird es beim nächsten Start. */
export async function checkForUpdateNow(): Promise<string> {
  if (!Updates.isEnabled) return 'In der Entwicklungsversion gibt es keine Updates (der Dev-Server hat Vorrang).';
  const check = await Updates.checkForUpdateAsync();
  if (!check.isAvailable) return 'Kein neues Update – die App ist aktuell.';
  const fetched = await Updates.fetchUpdateAsync();
  return fetched.isNew ? 'Update geladen – beim nächsten Start der App aktiv.' : 'Kein neues Update – die App ist aktuell.';
}

/** `downloadUrl` führt zur APK; auf dem iPhone kommt die neue Fassung über SideStore oder Sideloadly. */
export const IOS_INSTALL_HINT = 'Auf dem iPhone installierst du sie als neue IPA-Datei über SideStore oder Sideloadly.';

const HINT_KEY = 'versionHintShown';
let hintShownThisRun = false;

/**
 * Hinweis „Neue Version verfügbar“ laut Fern-Konfiguration: einmal pro neuer Version,
 * bei `minimumVersion` (App zu alt) bei jedem Start. Die App-Version stimmt mit der APK überein,
 * weil Updates nur auf dieselbe Version geladen werden (runtimeVersion-Richtlinie „appVersion“).
 */
export async function showVersionHintIfNeeded(): Promise<void> {
  const app = remoteConfig().app;
  const current = Constants.expoConfig?.version;
  if (!app || !current || hintShownThisRun || compareVersions(current, app.latestVersion) >= 0) return;
  const outdated = !!app.minimumVersion && compareVersions(current, app.minimumVersion) < 0;
  if (!outdated && (await getSetting(HINT_KEY)) === app.latestVersion) return;
  hintShownThisRun = true;
  await setSetting(HINT_KEY, app.latestVersion);
  const text = [
    app.message,
    outdated ? 'Diese Version ist zu alt – einige Funktionen gehen nicht mehr.' : undefined,
    `Installiert: ${current}, neu: ${app.latestVersion}`,
    Platform.OS === 'ios' ? IOS_INSTALL_HINT : undefined,
  ].filter(Boolean).join('\n\n');
  if (Platform.OS === 'ios') return Alert.alert('Neue Version verfügbar', text);
  Alert.alert('Neue Version verfügbar', text, [
    { text: 'Später', style: 'cancel' },
    { text: 'Herunterladen', onPress: () => Linking.openURL(app.downloadUrl) },
  ]);
}
