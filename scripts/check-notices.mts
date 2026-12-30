// Selbsttest für Mitteilungen (Updates, Erinnerungen) und Equalizer: `node scripts/check-notices.mts`
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { Release } from '../src/services/home.ts';

type Note = { identifier?: string; content: { title: string; body: string; data: Record<string, string> }; trigger: { channelId: string; date?: Date } };
const { notes } = (await import('expo-notifications')) as unknown as { notes: { granted: boolean; answer: boolean; shown: Note[] } };
const { tasks } = (await import('expo-task-manager')) as unknown as { tasks: Record<string, () => Promise<number>> };
const { background } = (await import('expo-background-task')) as unknown as { background: { registered: { minimumInterval: number } | null } };
const { updates } = (await import('expo-updates')) as unknown as { updates: { available: string | null; checks: number; fail: boolean } };

const { checkForNotice, isDue, scheduleUpdateCheck, setUpdateNotices, shouldAskForNotices } = await import('../src/services/updateNotice.ts');
const { reminderDate, reminderId, toggleReminder } = await import('../src/services/notifications.ts');
const { equalizerGains, EQ_PRESETS } = await import('../src/services/equalizer.ts');
const { playbackSettings } = await import('../src/services/playbackSettings.ts');
const { getDb } = await import('../src/database/db.ts');

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);
await getDb();
let latest = '0.6.0';
let online = true;
globalThis.fetch = (async () => {
  if (!online) throw new Error('kein Netz');
  return new Response(JSON.stringify({ schemaVersion: 1, app: { latestVersion: latest, downloadUrl: 'https://expo.dev/homebeat' } }));
}) as typeof fetch;
const day = (d: number, hour: number) => new Date(2026, 11, d, hour, 30);

// ── 1 Zeitpunkt ──────────────────────────────────────
{
  assert.equal(isDue(day(16, 5), undefined), false, 'nie nachts');
  assert.equal(isDue(day(16, 6), '2026-12-15'), true);
  assert.equal(isDue(day(16, 23), '2026-12-16'), false, 'heute schon geprüft');
  await scheduleUpdateCheck();
  assert.equal(background.registered?.minimumInterval, 180);
  await checkForNotice(day(16, 3));
  assert.equal(updates.checks, 0);
  ok('Prüfung erst ab 6 Uhr und einmal am Tag');
}

// ── 2 Melden, aber jede Version nur einmal ───────────
{
  await checkForNotice(day(16, 6));
  await checkForNotice(day(16, 9));
  assert.equal(updates.checks, 1);
  assert.equal(notes.shown.length, 0, 'nichts Neues, keine Mitteilung');
  assert.equal(await shouldAskForNotices(), false, 'ohne Hinweis wird nicht nach der Erlaubnis gefragt');

  updates.available = 'update-1';
  await checkForNotice(day(17, 6));
  assert.equal(notes.shown.length, 0, 'ohne Erlaubnis');
  assert.equal(await shouldAskForNotices(), true);
  assert.equal(await shouldAskForNotices(), false, 'nur einmal fragen');

  notes.granted = true;
  await checkForNotice(day(18, 7));
  await checkForNotice(day(19, 7));
  assert.deepEqual(notes.shown.map((s) => s.content.body), ['HomeBeat-Update bereit – App öffnen zum Aktivieren']);
  assert.equal(notes.shown[0].trigger.channelId, 'updates');

  latest = '0.7.0';
  await checkForNotice(day(20, 7));
  await checkForNotice(day(21, 7));
  assert.equal(notes.shown.length, 2);
  assert.equal(notes.shown[1].content.body, 'Neue HomeBeat-Version 0.7.0 – tippen zum Herunterladen');
  assert.deepEqual(notes.shown[1].content.data, { kind: 'apk', url: 'https://expo.dev/homebeat' });
  ok('Update und neue Version je einmal melden, Erlaubnis erst beim ersten Hinweis');
}

// ── 3 Ohne Netz, ausgeschaltet, Offline-Modus ────────
{
  online = false;
  updates.available = 'update-2';
  await assert.rejects(checkForNotice(day(22, 7)));
  assert.equal(notes.shown.length, 3, 'das eine kommt trotzdem, obwohl das andere scheitert');
  online = true;
  const before = updates.checks;
  await checkForNotice(day(22, 10));
  assert.equal(updates.checks, before + 1, 'nach einem Fehler am selben Tag noch einmal');
  assert.equal(notes.shown.length, 3, 'aber nicht doppelt gemeldet');

  updates.available = 'update-3';
  await playbackSettings.set({ offlineMode: true });
  await checkForNotice(day(23, 7));
  await playbackSettings.set({ offlineMode: false });
  await setUpdateNotices(false);
  assert.equal(background.registered?.minimumInterval, 180, 'bleibt angemeldet: räumt auch die leere Kachel weg');
  await checkForNotice(day(23, 8));
  assert.equal(notes.shown.length, 3);
  assert.equal(await tasks['homebeat-updates'](), 1);
  ok('Ohne Netz später noch einmal; aus bleibt aus');
}

// ── 4 Erinnerung zum Erscheinungstag ─────────────────
{
  const release = { date: '2027-02-05', kind: 'Album', item: { title: 'Neu (Deluxe)', artist: 'Testband' } } as unknown as Release;
  assert.deepEqual([reminderDate('2027-02-05').getDate(), reminderDate('2027-02-05').getHours()], [5, 9]);
  notes.shown = [];
  await toggleReminder(release);
  assert.equal(notes.shown[0].identifier, reminderId(release));
  assert.equal(notes.shown[0].content.title, 'Heute neu: Neu (Deluxe)');
  assert.equal(notes.shown[0].trigger.channelId, 'releases');
  await toggleReminder(release);
  assert.equal(notes.shown.length, 0, 'noch einmal tippen entfernt sie');
  ok('Erinnerung am Erscheinungstag um 9 Uhr');
}

// ── 5 Equalizer ──────────────────────────────────────
{
  assert.deepEqual(equalizerGains({ eqPreset: 'aus', eqGains: [5] }), []);
  assert.deepEqual(equalizerGains({ eqPreset: 'bass', eqGains: [] }), [...EQ_PRESETS.bass.gains]);
  assert.deepEqual(equalizerGains({ eqPreset: 'eigene', eqGains: [99, -99, 3, 'x' as never] }), [12, -12, 3, 0, 0], 'Werte aus einer Sicherung begrenzt');
  assert.deepEqual(equalizerGains({ eqPreset: 'toString' as never, eqGains: null as never }), []);
  ok('Equalizer: Voreinstellungen und eigene Werte');
}

console.log(`Alle ${n} Tests für Mitteilungen und Equalizer bestanden.`);
process.exit(0);
