// Selbsttest für Phase 8 (Android Auto, Google Cast, Bluetooth): `node scripts/check-devices.mts`
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { UnifiedItem } from '../src/types/UnifiedItem.ts';

type Entry = { mediaId: string; title: string; url?: string; children?: Entry[] };
type Media = { mediaId: string; url: string; title?: string };
const { player, emit } = (await import('@rntp/player')) as unknown as {
  player: { queue: Media[]; active: number; playing: boolean; position: number; seeks: number[]; config: { android: object }; menu?: { title: string; items: Entry[] }[]; remote: Record<string, (cmd: { performDefault: () => void }) => unknown> };
  emit: (event: string, data?: object) => unknown[];
};
const { native } = (await import('expo')) as unknown as { native: { work: number[]; ended: number; emit: (event: string, data?: object) => void } };
const { AppRegistry } = (await import('react-native')) as unknown as { AppRegistry: { tasks: Record<string, (d: { id: number }) => Promise<void>> } };

const { AudioPlayerService } = await import('../src/services/AudioPlayerService.ts');
const { AutoService } = await import('../src/services/AutoService.ts');
const { playbackErrorLines } = await import('../src/services/errorLog.ts');
const { keepAwake } = await import('../src/services/background.ts');
const { StreamResolver } = await import('../src/services/StreamResolver.ts');
const { playerStore } = await import('../src/services/playerStore.ts');
const { playbackSettings } = await import('../src/services/playbackSettings.ts');
const { createPlaylist } = await import('../src/database/playlistRepo.ts');
const { toggleFavorite } = await import('../src/database/trackRepo.ts');
const { queueDownloads, updateDownload } = await import('../src/database/downloadRepo.ts');
const { writeCache } = await import('../src/database/cacheRepo.ts');
const { addRecentSearch } = await import('../src/database/searchRepo.ts');
const { addRecognized } = await import('../src/database/recognizedRepo.ts');
const { getProvider } = await import('../src/providers/index.ts');
const { getDb } = await import('../src/database/db.ts');

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);
const song = (name: string, more: Partial<UnifiedItem> = {}): UnifiedItem => ({
  id: `yt:${name}`, type: 'track', title: name, artist: 'Testband', durationSec: 200, source: 'yt', isLive: false, isExplicit: false, ...more,
});
const station = (name: string) => song(name, { id: `radiobrowser:${name}`, type: 'station', source: 'radiobrowser', isLive: true, streamUrl: `https://radio/${name}` });
const until = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(done(), 'Zeitüberschreitung im Test');
};

await getDb();
globalThis.fetch = (async () => new Response(new Uint8Array(1), { status: 206 })) as typeof fetch;
let broken = false;
const attempt = (item: UnifiedItem) => [
  { key: 'test', resolve: async () => { if (broken) throw new Error('HTTP 403 (PO-Token 12 Zeichen: GEHEIM-abc_1) https://x/videoplayback?id=1&pot=GEHEIM%3D&n=2'); return { url: `https://test/${item.title}`, source: 'yt', via: 'Test', isLocal: false, mimeType: 'audio/webm', expiresAt: Date.now() + 60_000 }; } },
];
for (const id of ['yt', 'radiobrowser'] as const) {
  getProvider(id)!.streamAttempts = attempt;
  getProvider(id)!.fallbackStreamAttempts = undefined;
}
await playbackSettings.set({ autoplay: false });

// Inhalt der Bibliothek: 60 Favoriten, eine Playlist, ein Download, ein Lieblingssender.
for (let i = 1; i <= 60; i++) await toggleFavorite(song(`Fav${i}`));
const list = await createPlaylist('Fahrt | Urlaub', '🚗', [song('P1'), song('P2'), song('P3', { artist: 'ABBA & Friends' })]);
await queueDownloads([song('Geladen')]);
await updateDownload('yt:Geladen', { status: 'done', file_uri: 'file:///geladen.webm' });
await toggleFavorite(station('Mein Sender'));
await writeCache('auto:sender', [station('Mein Sender'), station('Hit FM')]);
// Suchen: ein angetippter Song, eine Textsuche (Treffer schon zwischengespeichert), ein erkannter Song.
await addRecentSearch('Alte Suche');
await writeCache('auto:suche:alte suche', [song('Treffer1', { artist: 'Andere' }), song('Treffer2', { artist: 'Andere' })]);
await addRecentSearch(song('Gesucht', { artist: 'Zebra' }));
await addRecognized({ title: 'Erkannt1', artist: 'Shazam-Band' });

AudioPlayerService.setup();
AutoService.setup();

// ── 1 Menü ───────────────────────────────────────────
const find = (items: Entry[], title: string): Entry => {
  for (const i of items) {
    if (i.title === title) return i;
    const below = i.children && (() => { try { return find(i.children!, title); } catch { return undefined; } })();
    if (below) return below;
  }
  throw new Error(`„${title}“ fehlt im Menü`);
};
const tab = (title: string) => player.menu!.find((c) => c.title === title)!.items;
const favs = () => find(tab('Bibliothek'), 'Favoriten').children!;
{
  await Promise.all(emit('BrowseRefreshRequested', { source: 'android-auto' }));
  assert.deepEqual(player.menu!.map((c) => c.title), ['Bibliothek', 'Radio', 'Suchen'], '„Start“ ist noch leer und fehlt');
  assert.equal(favs().length, 50, 'Liste im Auto ist gekürzt');
  assert.deepEqual(tab('Radio').map((i) => i.title), ['Mein Sender', 'Hit FM'], 'Lieblingssender zuerst, nicht doppelt');
  assert.deepEqual(tab('Bibliothek').map((i) => i.title), ['Favoriten', 'Eigene Playlists', 'Offline-Downloads'], 'leere Ordner fehlen');
  assert.deepEqual(tab('Suchen').map((i) => i.title), ['Letzte Suchen', 'Erkannt', 'Künstler von A bis Z']);
  assert.deepEqual(find(tab('Suchen'), 'Letzte Suchen').children!.map((i) => i.title), ['Gesucht', 'Alte Suche'], 'Song direkt, Text als Ordner');
  assert.deepEqual(find(tab('Suchen'), 'Alte Suche').children!.map((i) => i.title), ['Treffer1', 'Treffer2']);
  assert.deepEqual(find(tab('Suchen'), 'Künstler von A bis Z').children!.map((i) => i.title), ['ABBA', 'Testband'], 'A bis Z, erster Künstler, nur aus der Bibliothek');
  assert.equal(find(tab('Suchen'), 'Testband').children!.length, 25);
  assert.match(find(tab('Suchen'), 'Erkannt').children![0].mediaId, /^car:erkannt\|import:/);
  assert.equal(find(tab('Bibliothek'), '🚗 Fahrt | Urlaub').children!.length, 3);
  const ids: string[] = [];
  const collect = (items: Entry[]) => items.forEach((i) => (ids.push(i.mediaId), i.children && collect(i.children)));
  player.menu!.forEach((c) => collect(c.items));
  assert.equal(new Set(ids).size, ids.length, 'jede Kennung nur einmal');
  ok('Menü für Android Auto');
}

/** Wie der Player: Geschwister als Warteschlange einsetzen, Wechsel melden, dann „Play“. */
async function tapInCar(siblings: Entry[], title: string) {
  player.queue = siblings.filter((s) => s.url).map((s) => ({ mediaId: s.mediaId, url: s.url!, title: s.title }));
  player.active = player.queue.findIndex((q) => q.title === title);
  emit('MediaItemTransition', { item: player.queue[player.active], reason: 'playlistChanged' });
  player.active = 0; // beginCarSelection hat die übrigen entfernt
  player.remote.play({ performDefault: () => { player.playing = true; } });
}

// ── 2 Antippen startet die ganze Liste ───────────────
{
  await tapInCar(favs(), favs()[2].title);
  assert.equal(player.queue.length, 1, 'vom Platzhalter bleibt nur der angetippte Eintrag');
  assert.ok(player.playing);
  emit('PlaybackError', { code: 'source', message: 'Platzhalter' });
  emit('PlaybackStateChanged', { state: 'Ended' });
  await until(() => player.queue[0].url.startsWith('https://test/'));
  assert.equal(playerStore.get().queue.length, 60, 'gespielt wird die ganze Liste, nicht nur die 50 im Menü');
  assert.equal(playerStore.get().index, 2);
  assert.equal(playerStore.get().error, null);

  await tapInCar(find(tab('Bibliothek'), '🚗 Fahrt | Urlaub').children!, 'P2');
  await until(() => player.queue[0].url === 'https://test/P2');
  assert.deepEqual(playerStore.get().queue.map((e) => e.item.title), ['P1', 'P2', 'P3']);
  assert.equal(playerStore.get().queue[0].context?.id, `local:playlist:${list.id}`, 'zählt als Playlist bei „Kürzlich gehört“');

  await tapInCar(find(tab('Suchen'), 'Alte Suche').children!, 'Treffer2');
  await until(() => player.queue[0].url === 'https://test/Treffer2');
  assert.deepEqual(playerStore.get().queue.map((e) => e.item.title), ['Treffer1', 'Treffer2'], 'Treffer einer letzten Suche als Liste');

  await tapInCar(tab('Radio'), 'Hit FM');
  await until(() => player.queue[0].url === 'https://test/Hit FM');
  assert.equal(playerStore.get().queue.length, 1, 'Sender spielen allein');
  ok('Antippen im Auto: Song, Playlist, letzte Suche, Sender');
}

// ── 3 Fehler im Auto ─────────────────────────────────
{
  broken = true;
  StreamResolver.invalidate('yt:Fav60');
  await tapInCar(favs(), favs()[0].title);
  StreamResolver.invalidate(favs()[0].mediaId.split('|')[1]);
  await until(() => playerStore.get().error !== null);
  assert.equal(player.playing, false);
  // Das Sicherheits-Token steht weder in den Fehlerdetails noch im Bericht.
  const shown = [playerStore.get().error, ...playerStore.get().errorDetails, ...playbackErrorLines()].join('\n');
  assert.match(shown, /PO-Token 12 Zeichen\).*&pot=…&n=2/);
  assert.doesNotMatch(shown, /GEHEIM/);
  assert.match((player.queue[0] as { artist?: string }).artist ?? '', /Nicht abspielbar/);
  broken = false;
  player.remote.play({ performDefault: () => assert.fail('„Play“ nach einem Fehler heißt „Erneut versuchen“') });
  await until(() => player.queue[0].url.startsWith('https://test/'));

  player.queue = [{ mediaId: 'car:favoriten|yt:weg', url: 'asset://x' }];
  emit('MediaItemTransition', { item: player.queue[0], reason: 'playlistChanged' });
  await until(() => player.queue[0].title === 'Nicht mehr verfügbar');
  assert.equal(playerStore.get().loading, false);
  ok('Fehler im Auto: anhalten, erneut versuchen, veralteter Eintrag');
}

// ── 4 Cast ───────────────────────────────────────────
const cast = (state: string) => native.emit('onCastChange', { available: true, state, device: 'Küche', devices: [] });
{
  const { files } = (await import('expo-file-system')) as unknown as { files: Map<string, Uint8Array> };
  files.set('file:///geladen.webm', new Uint8Array(1));
  await AudioPlayerService.playItems([song('Geladen'), song('Danach')]);
  assert.equal(player.queue[0].url, 'file:///geladen.webm');
  Object.assign(player, { position: 42, playing: true, seeks: [] });
  cast('connecting');
  player.position = 0; // meldet schon das andere Gerät
  cast('connected');
  await until(() => player.queue[0].url === 'https://test/Geladen');
  assert.deepEqual(player.seeks, [42], 'gleiche Stelle');
  await until(() => player.queue.length === 2);
  cast('none');
  assert.equal(player.playing, false, 'nach dem Trennen spielt das Handy nicht von selbst laut weiter');
  await AudioPlayerService.playItems([song('Geladen')]);
  assert.equal(player.queue[0].url, 'file:///geladen.webm', 'auf dem Handy wieder die Datei');
  ok('Cast: Stream statt Datei, gleiche Stelle, Trennen pausiert');
}

// ── 5 Bluetooth ──────────────────────────────────────
{
  player.playing = false;
  native.emit('onBluetoothConnected');
  assert.equal(player.playing, false, 'Standard: aus');
  await playbackSettings.set({ bluetoothResume: true });
  native.emit('onBluetoothConnected');
  assert.equal(player.playing, true);
  ok('Bluetooth: weiterspielen nur mit Einstellung');
}

// ── 6 Wach bleiben, solange geladen wird ─────────────
{
  let finish = () => undefined as void;
  const work = keepAwake(new Promise<void>((r) => { finish = () => r(); }));
  const id = native.work.at(-1)!;
  let ended = false;
  const task = AppRegistry.tasks.HomeBeatWork({ id }).then(() => { ended = true; });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(ended, false, 'der Headless-Task läuft, bis die Arbeit fertig ist');
  finish();
  await Promise.all([work, task]);
  await assert.rejects(keepAwake(Promise.reject(new Error('x'))), /x/);
  await AppRegistry.tasks.HomeBeatWork({ id: 9999 }); // schon fertig → endet sofort
  ok('Arbeit im Hintergrund hält die App wach');
}

// ── Gerät, über das die Musik klingt (v9.3, Block 6) ──
{
  const { outputLabel } = await import('../src/services/sound.ts');
  assert.equal(outputLabel({ kind: 'phone', name: 'SM-G991B' }), null, 'Handy selbst: „Dieses Handy“');
  assert.equal(outputLabel({ kind: 'bluetooth', name: 'MEGABOOM 3' }), 'MEGABOOM 3 (Bluetooth)');
  assert.equal(outputLabel({ kind: 'bluetooth', name: ' ' }), 'Bluetooth-Gerät (Bluetooth)');
  assert.equal(outputLabel({ kind: 'wired', name: 'Headset' }), 'Kopfhörer mit Kabel');
  assert.equal(outputLabel({ kind: 'usb', name: '' }), 'USB-Gerät (USB)');
  ok('Name des Ausgabegeräts');
}

console.log(`Alle ${n} Tests für Auto & Geräte bestanden.`);
process.exit(0);
