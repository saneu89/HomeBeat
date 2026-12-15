// Selbsttest für Favoriten, Lieblingssender, Detailseiten und Künstler-Wiedergabe: `node scripts/check-library.mts` (ohne Netz)
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { UnifiedItem } from '../src/types/UnifiedItem.ts';

const { openDatabaseAsync } = await import('expo-sqlite');
const { MIGRATIONS, migrate } = await import('../src/database/migrations.ts');
const { toggleFavorite, isFavorite } = await import('../src/database/trackRepo.ts');
const { getFavoriteStations, getFavoriteTracks, getLibraryCounts, setFavoriteStationOrder } = await import('../src/database/libraryRepo.ts');
const { moved, sortFavorites } = await import('../src/utils/lists.ts');
const { formatTotalDuration, stationSubtitle } = await import('../src/utils/format.ts');
const { htmlToText, parseChapters } = await import('../src/services/chapters.ts');
const { isContainer, loadDetail, openDetail, openedItem } = await import('../src/services/details.ts');
const { getProvider } = await import('../src/providers/index.ts');
const { AudioPlayerService } = await import('../src/services/AudioPlayerService.ts');
const { playArtistSongs } = await import('../src/services/artistPlayback.ts');
const ARTIST = { id: 'yt:artist:x', type: 'artist', title: 'X', artist: '', source: 'yt', isLive: false, isExplicit: false } as const;
const { playerStore } = await import('../src/services/playerStore.ts');
const { player } = (await import('@rntp/player')) as unknown as { player: { queue: { mediaId: string }[]; seeks: number[] } };
const { pushed } = (await import('expo-router')) as unknown as { pushed: unknown[] };

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);
const item = (id: string, title: string, more: Partial<UnifiedItem> = {}): UnifiedItem => ({
  id, type: 'track', source: 'yt', title, artist: 'Künstler', durationSec: 200, isLive: false, isExplicit: false, ...more,
});
const station = (id: string, title: string): UnifiedItem =>
  item(`radiobrowser:${id}`, title, { type: 'station', source: 'radiobrowser', artist: 'Rock', album: 'Deutschland', isLive: true, durationSec: undefined, streamUrl: `https://s/${id}` });
const titles = (items: UnifiedItem[]) => items.map((i) => i.title);
const tick = () => new Promise((r) => setTimeout(r, 5));

// ── Migration 3: per Herz gemerkte Sender ziehen aus den Favoriten um ──
{
  const db = await openDatabaseAsync('alt');
  for (const sql of MIGRATIONS.slice(0, 2)) await db.execAsync(sql);
  await db.execAsync('PRAGMA user_version = 2');
  const cols = (await db.getAllAsync<{ name: string; notnull: number; dflt_value: unknown }>('PRAGMA table_info(tracks)')).filter((c) => c.notnull && c.dflt_value === null && c.name !== 'id');
  for (const [id, type, at] of [['yt:a', 'track', 1], ['radiobrowser:x', 'station', 2], ['radiobrowser:y', 'station', 3]] as const) {
    const value = (c: string) => (c === 'type' ? type : c === 'source' ? id.split(':')[0] : c.endsWith('_at') ? 0 : id);
    await db.runAsync(`INSERT INTO tracks (id, ${cols.map((c) => c.name).join(', ')}) VALUES (?${', ?'.repeat(cols.length)})`, id, ...cols.map((c) => value(c.name)));
    await db.runAsync('INSERT INTO favorites (track_id, added_at) VALUES (?, ?)', id, at);
  }
  await migrate(db);
  assert.deepEqual(await db.getAllAsync('SELECT track_id FROM favorites'), [{ track_id: 'yt:a' }]);
  assert.deepEqual(await db.getAllAsync('SELECT track_id, position, stream_url FROM favorite_stations ORDER BY position'), [
    { track_id: 'radiobrowser:y', position: 0, stream_url: null },
    { track_id: 'radiobrowser:x', position: 1, stream_url: null },
  ]);
  ok('Migration: Sender ziehen aus den Favoriten zu den Lieblingssendern');
}

// ── Favoriten ───────────────────────────────────────────────
assert.deepEqual(await getFavoriteTracks(), []);
const songs = [item('yt:1', 'Öl', { artist: 'Zoe' }), item('yt:2', 'apfel', { artist: 'ärzte' }), item('yt:3', 'Zug', { artist: 'Anna' })];
for (const s of songs) {
  assert.equal(await toggleFavorite(s), true);
  await tick();
}
assert.equal((await getLibraryCounts()).favorites, 3);
const favorites = await getFavoriteTracks();
assert.deepEqual(titles(sortFavorites(favorites, 'added')), ['Zug', 'apfel', 'Öl']);
assert.deepEqual(titles(sortFavorites(favorites, 'title')), ['apfel', 'Öl', 'Zug']);
assert.deepEqual(titles(sortFavorites(favorites, 'artist')), ['Zug', 'apfel', 'Öl']);
assert.equal(await toggleFavorite(songs[0]), false);
assert.deepEqual(titles(await getFavoriteTracks()), ['Zug', 'apfel']);
ok('Favoriten: alle, Sortierungen, Entfernen');

// ── Lieblingssender ─────────────────────────────────────────
const [a, b, c] = [station('a', 'Antenne'), station('b', 'Bayern 3'), station('c', 'Cosmo')];
for (const s of [a, b, c]) assert.equal(await toggleFavorite(s), true);
assert.deepEqual(titles(await getFavoriteStations()), ['Antenne', 'Bayern 3', 'Cosmo']);
assert.equal((await getFavoriteStations())[0].streamUrl, 'https://s/a');
assert.equal((await getFavoriteTracks()).length, 2, 'Sender stehen nicht bei den Favoriten');
assert.deepEqual([(await getLibraryCounts()).favorites, (await getLibraryCounts()).stations], [2, 3]);
await setFavoriteStationOrder(moved([a, b, c], 2, 0).map((s) => s.id));
assert.deepEqual(titles(await getFavoriteStations()), ['Cosmo', 'Antenne', 'Bayern 3']);
assert.equal(await toggleFavorite(a), false);
assert.equal(await isFavorite(a.id), false);
assert.equal(await toggleFavorite(a), true);
assert.deepEqual(titles(await getFavoriteStations()), ['Cosmo', 'Bayern 3', 'Antenne'], 'neu gemerkte ans Ende');
assert.deepEqual(moved([1, 2, 3, 4], 0, 2), [2, 3, 1, 4]);
assert.equal(stationSubtitle({ ...a, bitrateKbps: 128, codec: 'MP3' }), 'Rock • Deutschland • 128 kbps MP3');
ok('Lieblingssender: merken, sortieren, entfernen, Stream-Adresse');

// ── Zeitmarken ──────────────────────────────────────────────
const starts = (text: string, duration?: number) => parseChapters(text, duration).map((x) => `${x.startSec} ${x.title}`);
assert.deepEqual(starts('Mein Set\n00:00:00 - Intro\n00:05:29 - Eins\n1:00:10 - Zwei'), ['0 Intro', '329 Eins', '3610 Zwei']);
assert.deepEqual(starts('(00:05:50) A\n[00:06:31]  19:26 & SOLANCE\n07:00 | C'), ['350 A', '391 19:26 & SOLANCE', '420 C']);
assert.deepEqual(starts('1.     Erster   00:00:25\n2.  Zweiter 00:04:00\n3.  Dritter 00:08:00'), ['25 Erster', '240 Zweiter', '480 Dritter']);
assert.deepEqual(starts('01. 00:00 A\n02. 04:00 B\n03. 08:00 C'), ['0 A', '240 B', '480 C']);
assert.deepEqual(starts('00:00 A\n04:00 B'), [], 'zwei Zeilen reichen nicht');
assert.deepEqual(starts('20:00 Einlass\n19:00 Kasse\n21:00 Beginn'), [], 'nicht aufsteigend');
assert.deepEqual(starts('00:00 A\n04:00 B\n08:00 C', 400), [], 'länger als die Aufnahme');
assert.equal(htmlToText('<div>A &amp; B<br>C&#39;s &unbekannt;</div><p>D</p>'), "A & B\nC's &unbekannt;\nD");
ok('Zeitmarken: Schreibweisen aus echten Beschreibungen, keine vorgetäuschten Titel');

// ── Detailseiten ────────────────────────────────────────────
const hearthis = getProvider('hearthis')!;
const archive = getProvider('archive')!;
const yt = getProvider('yt')!;
{
  const set = item('hearthis:dj/set', 'Set', { type: 'mix', source: 'hearthis', durationSec: 3600 });
  hearthis.getDescription = async () => '00:00 A\n10:00 B\n20:00 C';
  const d = await loadDetail(set);
  assert.deepEqual([d.single, d.tracks, d.chapters.length], [true, [set], 3]);
  hearthis.getDescription = async () => { throw new Error('offline'); };
  assert.deepEqual((await loadDetail(set)).chapters, [], 'ohne Beschreibung bleibt die Seite benutzbar');

  const concert = item('archive:gig', 'Konzert', { type: 'album', source: 'archive' });
  const files = [item('archive:gig/1.mp3', 'Eins'), item('archive:gig/2.mp3', 'Zwei')];
  archive.getDescription = async () => '<p>00:00 A<br>01:00 B<br>02:00 C</p>';
  archive.getAlbumTracks = async () => files;
  assert.deepEqual([(await loadDetail(concert)).single, (await loadDetail(concert)).chapters], [false, []], 'mehrere Dateien = echte Titelliste');
  archive.getAlbumTracks = async () => files.slice(0, 1);
  assert.deepEqual([(await loadDetail(concert)).single, (await loadDetail(concert)).chapters.length], [true, 3], 'eine Datei = Einzelaufnahme');
  yt.getAlbumTracks = async () => { throw new Error('HTTP 500'); };
  await assert.rejects(loadDetail(item('yt:album:x', 'Album', { type: 'album' })), /HTTP 500/);

  globalThis.fetch = (async () => Response.json({ data: [{ id: 7, title: 'Lied', duration: 100, artist: { name: 'Band' } }] })) as typeof fetch;
  const dz = await loadDetail(item('deezer:album:5', 'Platte', { type: 'album', source: 'deezer', artworkUrl: 'https://c/x%2Fy.jpg' }));
  assert.deepEqual([dz.tracks[0].title, dz.tracks[0].album, dz.tracks[0].artworkUrl], ['Lied', 'Platte', 'https://c/x%2Fy.jpg']);

  assert.ok(isContainer(item('librivox:buch', 'Buch', { type: 'audiobook' })) && !isContainer(item('librivox:buch/1.mp3', 'Kapitel', { type: 'audiobook' })));
  openDetail(concert);
  assert.equal(openedItem(concert.id), concert);
  assert.deepEqual(pushed, [{ pathname: '/detail', params: { id: 'archive:gig' } }]);
  assert.equal(formatTotalDuration(files), '7 Min.');
  assert.equal(formatTotalDuration([item('x', 'x', { durationSec: 4320 })]), '1 Std. 12 Min.');
  assert.equal(formatTotalDuration([files[0], item('x', 'x', { durationSec: undefined })]), '', 'keine halbe Summe');
  ok('Detailseiten: Titelliste, Einzelaufnahme, Deezer-Album, Fehler');
}

// ── Abspielen ab Titel, Sprung zu einer Zeitmarke ───────────
globalThis.fetch = (async () => new Response('x'.repeat(10), { status: 206 })) as typeof fetch;
yt.streamAttempts = (i) => [
  { key: 'test', resolve: async () => ({ url: `https://a/${i.id}`, source: 'yt', via: 'Test', isLocal: true, expiresAt: Date.now() + 1e6 }) },
];
const queue = () => playerStore.get().queue.map((e) => e.item.title);
{
  const list = [1, 2, 3, 4].map((i) => item(`yt:t${i}`, `T${i}`));
  await AudioPlayerService.playItems(list, 2);
  assert.deepEqual([queue(), playerStore.get().index, playerStore.get().error], [['T1', 'T2', 'T3', 'T4'], 2, null]);
  await AudioPlayerService.playAt(list[2], 600);
  assert.deepEqual([queue().length, player.seeks.at(-1)], [4, 600], 'läuft schon → nur springen');
  await AudioPlayerService.playAt(list[0], 300);
  assert.deepEqual([queue(), player.seeks.at(-1)], [['T1'], 300]);
  ok('Antippen spielt ab dort, Zeitmarke springt');
}

// ── Alle Songs des Künstlers ────────────────────────────────
const song = (i: number) => item(`yt:s${i}`, `S${i}`);
const pageOf = (p: number, size = 20) => Array.from({ length: size }, (_, i) => song(p * 100 + i));
{
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  yt.artistSongs = async function* () {
    yield [];
    yield pageOf(1);
    await gate;
    yield pageOf(2);
    yield pageOf(3);
  };
  await playArtistSongs(ARTIST, true);
  await tick();
  assert.equal(queue().length, 20, 'startet mit der ersten Seite, ohne auf den Rest zu warten');
  assert.notDeepEqual(queue(), titles(pageOf(1)));
  const before = playerStore.get().queue.slice(0, 2);
  assert.equal(player.queue[1]?.mediaId, before[1].uid, 'nächster Titel ist vorgeladen');
  release();
  await tick();
  assert.deepEqual(playerStore.get().queue.slice(0, 2), before, 'laufender und vorgeladener Titel bleiben');
  assert.deepEqual([...queue()].sort(), titles([...pageOf(1), ...pageOf(2), ...pageOf(3)]).sort(), 'alle Songs, jeder einmal');
  assert.ok(queue().slice(2, 22).some((t) => /^S[23]/.test(t)), 'nachgeladene Songs sind eingemischt, nicht angehängt');

  await playArtistSongs(ARTIST, false);
  await tick();
  assert.deepEqual(queue(), titles([...pageOf(1), ...pageOf(2), ...pageOf(3)]), 'Abspielen behält die Reihenfolge');
}
{
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  yt.artistSongs = async function* () {
    yield pageOf(1, 1);
    await gate;
    yield pageOf(2);
  };
  await playArtistSongs(ARTIST, true);
  await AudioPlayerService.playItems([song(999)]);
  release();
  await tick();
  assert.deepEqual(queue(), ['S999'], 'andere Wiedergabe gestartet → nichts mehr einmischen');

  yt.artistSongs = async function* () {
    yield pageOf(1, 1);
    throw new Error('offline');
  };
  await playArtistSongs(ARTIST, true);
  await tick();
  assert.equal(queue().length, 1, 'Fehler beim Nachladen stoppt die Wiedergabe nicht');
  yt.artistSongs = async function* () {};
  await assert.rejects(playArtistSongs(ARTIST, true), /Keine Songs/);
}
{
  // Nach einem Fehler darf das Nachladen keinen nächsten Titel bereitlegen.
  await AudioPlayerService.playItems([song(1)]);
  playerStore.set({ error: 'kaputt' });
  AudioPlayerService.addToQueue(pageOf(2), { shuffle: true });
  await tick();
  assert.equal(player.queue.length, 1);
}
ok('Künstler: sofortiger Start, Rest wird eingemischt, Abbruch bei anderer Wiedergabe');

// Fehlertexte für Bildschirme: verständlich, ohne Token; Unbekanntes bleibt im Original.
{
  const { errorText } = await import('../src/utils/errorText.ts');
  assert.match(errorText(new TypeError('Network request failed')), /^Keine Verbindung/);
  assert.match(errorText(new Error('java.net.UnknownHostException: Unable to resolve host "x.de"')), /^Keine Verbindung/);
  assert.match(errorText(Object.assign(new Error('Aborted'), { name: 'AbortError' })), /zu lange gedauert/);
  assert.match(errorText('Zeitüberschreitung'), /zu lange gedauert/);
  assert.match(errorText(new Error('HTTP 503 bei api.deezer.com')), /Störung/);
  assert.equal(errorText(new Error('Diese Liste gibt es nicht.')), 'Diese Liste gibt es nicht.');
  assert.ok(!errorText(new Error('Fehler bei https://x/y?pot=GEHEIM123')).includes('GEHEIM'));
  ok('Fehlertexte: verständlich und ohne Token');
}

console.log(`Alle ${n} Bibliotheks-Tests bestanden.`);
process.exit(0);
