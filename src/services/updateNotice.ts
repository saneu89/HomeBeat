import * as BackgroundTask from 'expo-background-task';
import Constants from 'expo-constants';
import * as TaskManager from 'expo-task-manager';
import * as Updates from 'expo-updates';
import { Platform } from 'react-native';

import { compareVersions } from '@/config/remote';
import { getSetting, setSetting } from '@/database/settingsRepo';
import { isoDay } from '@/services/home';

import { keepAwake } from './background';
import { askForNotifications, notificationsAllowed, notify, type NoticeData } from './notifications';
import { playbackSettings } from './playbackSettings';
import { refreshRemoteConfig, remoteConfig, remoteConfigStatus } from './RemoteConfigService';
import { removeOrphanTile } from './orphanTile';
import { noteStart } from './startLog';

/**
 * Update-Benachrichtigung ohne Server: Android startet die Prüfung alle paar Stunden im Hintergrund, geprüft wird
 * nur einmal am Tag ab 6 Uhr. Jede Version wird höchstens einmal gemeldet. Läuft auch ohne Oberfläche (index.ts),
 * deshalb hier nichts mit Komponenten oder expo-router laden.
 */
const TASK = 'homebeat-updates';
const EVERY_MIN = 180;
const FROM_HOUR = 6;
/** Schalter „Bei Updates benachrichtigen“ (in der Sicherung), Standard an. */
const ENABLED_KEY = 'updateNotify';
const STATE_KEY = 'updateNotice';

interface NoticeState {
  /** Letzter Tag mit vollständiger Prüfung. */
  checkedOn?: string;
  /** Schon gemeldet. */
  updateId?: string;
  apk?: string;
  /** Es gab etwas zu melden, aber die Erlaubnis fehlt → beim nächsten Öffnen fragen. */
  ask?: boolean;
  asked?: boolean;
}

const loadState = async (): Promise<NoticeState> => {
  try {
    return JSON.parse((await getSetting(STATE_KEY)) ?? '{}') as NoticeState;
  } catch {
    return {};
  }
};
const saveState = async (patch: NoticeState) => setSetting(STATE_KEY, JSON.stringify({ ...(await loadState()), ...patch }));

export const updateNoticesOn = async (): Promise<boolean> => (await getSetting(ENABLED_KEY)) !== '0';

/** Ab 6 Uhr und heute noch nicht geprüft. */
export const isDue = (now: Date, checkedOn: string | undefined): boolean => now.getHours() >= FROM_HOUR && checkedOn !== isoDay(now);

/** Neues Update suchen und laden; liefert seine Kennung. */
async function newUpdate(): Promise<string | null> {
  if (!Updates.isEnabled || !(await Updates.checkForUpdateAsync()).isAvailable) return null;
  const fetched = await Updates.fetchUpdateAsync();
  return (fetched.isNew && fetched.manifest?.id) || null;
}

async function newApk(): Promise<{ version: string; url: string } | null> {
  await refreshRemoteConfig();
  const { error } = remoteConfigStatus();
  if (error) throw new Error(error);
  const app = remoteConfig().app;
  const current = Constants.expoConfig?.version;
  return app && current && compareVersions(current, app.latestVersion) < 0 ? { version: app.latestVersion, url: app.downloadUrl } : null;
}

/** Eine Prüfung; wirft, wenn ein Teil davon nicht geklappt hat (dann versucht es der nächste Lauf noch einmal). */
export async function checkForNotice(now = new Date()): Promise<void> {
  const state = await loadState();
  if (!isDue(now, state.checkedOn) || playbackSettings.get().offlineMode || !(await updateNoticesOn())) return;
  const [update, apk] = await Promise.allSettled([newUpdate(), newApk()]);
  const notices: { text: string; data: NoticeData; done: NoticeState }[] = [];
  if (update.status === 'fulfilled' && update.value && update.value !== state.updateId) {
    notices.push({ text: 'HomeBeat-Update bereit – App öffnen zum Aktivieren', data: { kind: 'update' }, done: { updateId: update.value } });
  }
  if (apk.status === 'fulfilled' && apk.value && apk.value.version !== state.apk) {
    const { version, url } = apk.value;
    notices.push({ text: `Neue HomeBeat-Version ${version} – tippen zum Herunterladen`, data: { kind: 'apk', url }, done: { apk: version } });
  }
  if (notices.length > 0 && !(await notificationsAllowed())) await saveState({ ask: true });
  else {
    for (const { text, data, done } of notices) {
      await notify('updates', 'HomeBeat', text, data);
      await saveState(done);
    }
  }
  for (const r of [update, apk]) if (r.status === 'rejected') throw r.reason;
  await saveState({ checkedOn: isoDay(now) });
}

// Muss beim Laden der App feststehen, auch wenn Android sie ohne Oberfläche startet.
TaskManager.defineTask(TASK, async () => {
  void noteStart('Hintergrundprüfung');
  try {
    // Aufräumen bei jedem Lauf, auch wenn heute schon geprüft wurde, offline oder die Hinweise aus sind.
    await keepAwake(removeOrphanTile().then(() => checkForNotice()));
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/**
 * Beim App-Start und nach dem Umschalten: Hintergrundprüfung anmelden – immer, weil sie auch die verwaiste
 * Wiedergabe-Kachel wegräumt (orphanTile.ts); bei ausgeschalteten Hinweisen meldet sie nichts.
 * iOS: keine Update-Mitteilungen; expo-updates und die Fern-Konfiguration prüfen dort bei jedem App-Start.
 */
export async function scheduleUpdateCheck(): Promise<void> {
  if (Platform.OS === 'ios') return;
  await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: EVERY_MIN });
}

export async function setUpdateNotices(on: boolean): Promise<void> {
  await setSetting(ENABLED_KEY, on ? '1' : '0');
  await scheduleUpdateCheck();
  if (on) await askForNotifications();
}

/** Gab es schon einen Hinweis, der mangels Erlaubnis nicht ankam? Dann einmal fragen – nie beim ersten Start. */
export async function shouldAskForNotices(): Promise<boolean> {
  const { ask, asked } = await loadState();
  if (!ask || asked || !(await updateNoticesOn()) || (await notificationsAllowed())) return false;
  await saveState({ asked: true });
  return true;
}
