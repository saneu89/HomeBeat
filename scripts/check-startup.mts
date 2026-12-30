// Selbsttest v9.3, Block 2: Start ohne Oberfläche richtet den Player nicht ein, leere Sitzung wird beendet.
// `node scripts/check-startup.mts`
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { UnifiedItem } from '../src/types/UnifiedItem.ts';

type Cmd = { performDefault: () => void };
const { player, emit } = (await import('@rntp/player')) as unknown as {
  player: { queue: { mediaId: string; url: string }[]; position: number; seeks: number[]; setups?: number; destroyed?: number; menu?: unknown[]; remote: Record<string, (cmd: Cmd) => unknown> };
  emit: (event: string, data?: object) => unknown[];
};
const { AppState } = (await import('react-native')) as unknown as { AppState: { change: (s: string) => void } };
const { tasks } = (await import('expo-task-manager')) as unknown as { tasks: Record<string, () => Promise<number>> };
type Presented = { request: { identifier: string; content: { title: string | null } } };
const { notes } = (await import('expo-notifications')) as unknown as { notes: { presented: Presented[] } };
const tile = (title: string | null): Presented => ({ request: { identifier: 'expo-notifications://foreign_notifications?id=1001', content: { title } } });

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);
const until = async (what: string, done: () => boolean) => {
  for (let i = 0; i < 300 && !done(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(done(), `Zeitüberschreitung: ${what}`);
};
const song = (name: string): UnifiedItem => ({ id: `yt:${name}`, type: 'track', title: name, artist: 'Band', durationSec: 200, source: 'yt', isLive: false, isExplicit: false });

// Wie index.ts: Sitzung und Update-Prüfung laden, aber (noch) keine Oberfläche.
const { startUi } = await import('../src/services/playbackSession.ts');
await import('../src/services/updateNotice.ts');
const { AudioPlayerService } = await import('../src/services/AudioPlayerService.ts');
const { startLogLines } = await import('../src/services/startLog.ts');
const { getProvider } = await import('../src/providers/index.ts');
const { getDb } = await import('../src/database/db.ts');
const { playerStore } = await import('../src/services/playerStore.ts');
const { playbackSettings } = await import('../src/services/playbackSettings.ts');
const { music } = (await import('expo')) as unknown as { music: { callListeners: { event: string; l: (e: { inCall: boolean }) => void }[] } };
const { toggleFavorite } = await import('../src/database/trackRepo.ts');
await getDb();
await toggleFavorite(song('Favorit'));
globalThis.fetch = (async () => new Response(new Uint8Array(1), { status: 206 })) as typeof fetch;
getProvider('yt')!.streamAttempts = (item) => [
  { key: 'test', resolve: async () => ({ url: `https://test/${item.title}`, source: 'yt', via: 'Test', isLocal: false, mimeType: 'audio/mp4', expiresAt: Date.now() + 60_000 }) },
];
getProvider('yt')!.fallbackStreamAttempts = undefined;

// ── 1 Hintergrundprüfung, Android-Auto-Menü, fremde Ereignisse ──
{
  AppState.change('background');
  notes.presented = [tile('Echter Song'), { request: { identifier: 'release:x', content: { title: null } } }];
  await tasks['homebeat-updates']();
  assert.equal(notes.presented.length, 2, 'Kachel mit Titel und fremde Mitteilungen bleiben');
  notes.presented[0] = tile(null);
  await tasks['homebeat-updates']();
  assert.deepEqual(notes.presented.map((p) => p.request.identifier), ['release:x'], 'leere Kachel weg, die übrige Mitteilung bleibt');
  assert.equal(player.setups, undefined, 'Update-Prüfung richtet den Player nicht ein');
  await Promise.all(emit('BrowseRefreshRequested', { source: 'android-auto' }));
  assert.ok(player.menu?.length, 'Auto-Menü steht ohne Player');
  emit('PlaybackStateChanged', { state: 'Ready' });
  emit('IsPlayingChanged', {});
  emit('MediaItemTransition', { item: null, reason: 'playlistChanged' });
  assert.equal(player.setups, undefined, 'Ereignisse ohne neuen Titel richten ihn nicht ein');
  const log = (await startLogLines()).join('\n');
  assert.match(log, /Hintergrundprüfung → Android Auto – ohne Player, leere Kachel entfernt/, log);
  ok('Hintergrundprüfung und Auto-Menü ohne Player, leere Kachel entfernt, Startprotokoll mit Auslösern');
}

// ── 2 Ein Titel im Auto richtet ihn ein, die Oberfläche nicht noch einmal ──
{
  emit('MediaItemTransition', { item: { mediaId: 'car:x|yt:a' }, reason: 'seek' });
  assert.equal(player.setups, 1, 'angetippt im Auto → eingerichtet');
  notes.presented = [tile(null)];
  await tasks['homebeat-updates']();
  await startUi();
  await startUi();
  assert.equal(notes.presented.length, 1, 'Player eingerichtet (Auto) → nichts wird entfernt');
  notes.presented = [];
  assert.equal(player.setups, 1, 'setup wirkt nur einmal');
  assert.match((await startLogLines())[1], /Android Auto → Wiedergabe → Oberfläche – Player eingerichtet \(Wiedergabe\)/);
  ok('Ein Titel im Auto richtet den Player ein, mehrfacher Aufruf wirkt einmal');
}

// ── 3 Stopp im Hintergrund beendet die Sitzung, Play setzt an der Stelle fort ──
{
  AppState.change('active');
  await AudioPlayerService.playItems([song('Eins')]);
  await until('spielt', () => player.queue.some((m) => m.mediaId) && player.queue[0].url === 'https://test/Eins');
  player.position = 42;
  await player.remote.stop({ performDefault: () => undefined });
  assert.equal(player.destroyed, undefined, 'App sichtbar: Sitzung bleibt');
  AppState.change('background');
  assert.equal(player.destroyed, 1, 'App unsichtbar und Player leer → Sitzung beendet');
  player.seeks = [];
  await player.remote.play({ performDefault: () => undefined });
  await until('wieder geladen', () => player.queue[0]?.url === 'https://test/Eins');
  assert.equal(player.setups, 2, 'neu eingerichtet');
  assert.deepEqual(player.seeks, [42], 'an der gemerkten Stelle');
  ok('Stopp bei unsichtbarer App beendet die Sitzung, Play setzt an derselben Stelle fort');
}

// ── 4 Geöffnet, nichts gespielt, verlassen → Sitzung endet; nicht beim Laden ──
{
  AppState.change('active');
  playerStore.set({ queue: [], index: 0, loading: false, error: null });
  player.queue = [];
  const before = player.destroyed ?? 0;
  playerStore.set({ loading: true });
  AppState.change('background');
  assert.equal(player.destroyed ?? 0, before, 'während des Ladens bleibt sie');
  playerStore.set({ loading: false });
  AppState.change('active');
  AppState.change('background');
  assert.equal(player.destroyed, before + 1, 'ohne Titel → beendet');
  ok('Ohne geladenen Titel endet die Sitzung beim Verlassen, nicht während des Ladens');
}

// ── 5 Anruf-Erkennung folgt der Einstellung bei jedem Einrichten, nie doppelt ──
{
  const calls = () => music.callListeners.filter((e) => e.event === 'onCallChange');
  assert.equal(calls().length, 0, 'exklusiv: keine Anruf-Erkennung');
  playbackSettings.set({ mixWithOthers: true });
  AppState.change('active');
  notes.presented = [tile(null)];
  await startUi();
  assert.equal(notes.presented.length, 0, 'Oberfläche ohne Player: leere Kachel vor dem Einrichten entfernt');
  assert.equal(calls().length, 1, 'nach dem Neueinrichten mit „Neben anderen Apps“ angemeldet');
  player.playing = true;
  calls()[0].l({ inCall: true });
  assert.equal(player.playing, false, 'Anruf pausiert');
  calls()[0].l({ inCall: false });
  assert.equal(player.playing, true, 'danach weiter');
  AppState.change('background');
  AppState.change('active');
  await startUi();
  assert.equal(calls().length, 1, 'kein doppelter Listener');
  playbackSettings.set({ mixWithOthers: false });
  AppState.change('background');
  AppState.change('active');
  await startUi();
  assert.equal(calls().length, 0, 'wieder exklusiv: abgemeldet (Android pausiert selbst)');
  ok('Anruf-Erkennung nach jedem Einrichten passend zur Einstellung, ohne doppelten Listener');
}

console.log(`Alle ${n} Tests für den Start bestanden.`);
process.exit(0);
