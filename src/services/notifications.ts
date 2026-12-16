import { errorText } from '@/utils/errorText';
import * as Notifications from 'expo-notifications';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { countdown, releaseKey, type Release } from './home';
import { toast } from './toastStore';

/**
 * Mitteilungen auf dem Handy (ohne Server, nur örtlich geplant): Updates und Erinnerungen an Veröffentlichungen.
 * Jede Art hat einen eigenen Kanal, getrennt von der Wiedergabe-Benachrichtigung (die gehört @rntp/player).
 */
export const CHANNELS = {
  updates: 'Updates',
  releases: 'Neuerscheinungen',
} as const;

/** Was beim Antippen passieren soll (NotificationTaps). */
export type NoticeData = { kind: 'update' } | { kind: 'apk'; url: string } | { kind: 'release'; artist: string };

// Auch zeigen, wenn die App gerade offen ist.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export const notificationsAllowed = async (): Promise<boolean> => (await Notifications.getPermissionsAsync()).granted;

/** Fragt ab Android 13 und auf dem iPhone nach der Erlaubnis. Android zeigt die Frage erst, wenn es einen Kanal gibt. */
export async function askForNotifications(): Promise<boolean> {
  await createChannel('updates');
  return (await Notifications.requestPermissionsAsync()).granted;
}

const createChannel = (id: keyof typeof CHANNELS) =>
  Notifications.setNotificationChannelAsync(id, { name: CHANNELS[id], importance: Notifications.AndroidImportance.DEFAULT });

export async function notify(channelId: keyof typeof CHANNELS, title: string, body: string, data: NoticeData): Promise<void> {
  await createChannel(channelId);
  await Notifications.scheduleNotificationAsync({ content: { title, body, data }, trigger: { channelId } });
}

// ─── Erinnerung zum Erscheinungstag ──────────────────

const PREFIX = 'release:';
const REMIND_AT_HOUR = 9;
export const reminderId = (release: Release) => PREFIX + releaseKey(release);
/** 9 Uhr am Erscheinungstag, Ortszeit. */
export function reminderDate(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, REMIND_AT_HOUR);
}

let planned: ReadonlySet<string> | null = null;
const listeners = new Set<() => void>();
const show = (next: ReadonlySet<string>) => {
  planned = next;
  listeners.forEach((l) => l());
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Das Handy merkt sich die geplanten Mitteilungen selbst, eine eigene Tabelle ist nicht nötig.
  if (!planned) {
    Notifications.getAllScheduledNotificationsAsync()
      .then((all) => show(new Set(all.map((n) => n.identifier).filter((id) => id.startsWith(PREFIX)))))
      .catch(() => undefined);
  }
  return () => listeners.delete(listener);
}

export const useHasReminder = (release: Release) => useSyncExternalStore(subscribe, () => planned?.has(reminderId(release)) ?? false);

export async function toggleReminder(release: Release): Promise<void> {
  const identifier = reminderId(release);
  const { title, artist } = release.item;
  try {
    if (planned?.has(identifier)) {
      await Notifications.cancelScheduledNotificationAsync(identifier);
      show(new Set([...planned].filter((id) => id !== identifier)));
      toast.show('Erinnerung entfernt');
      return;
    }
    if (!(await askForNotifications())) {
      toast.show(`Erlaube HomeBeat dafür ${Platform.OS === 'ios' ? 'Mitteilungen in den iPhone-Einstellungen' : 'Benachrichtigungen in den Android-Einstellungen'}.`, 4000);
      return;
    }
    await createChannel('releases');
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: { title: `Heute neu: ${title}`, body: `${artist} – in HomeBeat anhören`, data: { kind: 'release', artist } satisfies NoticeData },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: reminderDate(release.date), channelId: 'releases' },
    });
    show(new Set([...(planned ?? []), identifier]));
    toast.show(`Erinnerung gesetzt: ${countdown(release.date, new Date())}`);
  } catch (e) {
    toast.show(`Erinnerung nicht möglich: ${errorText(e)}`, 4000);
  }
}
