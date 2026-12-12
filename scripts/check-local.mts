// Selbsttest für „Auf diesem Handy“: `node scripts/check-local.mts` (ohne Netz, natives Modul ersetzt)
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { UnifiedItem } from '../src/types/UnifiedItem.ts';

const { findLocalFile, requestLocalMusic, scanLocalMusic, searchLocalMusic } = await import('../src/services/localMusic.ts');
const { StreamResolver } = await import('../src/services/StreamResolver.ts');
const { AudioPlayerService } = await import('../src/services/AudioPlayerService.ts');
const { playerStore } = await import('../src/services/playerStore.ts');
const { getProvider } = await import('../src/providers/index.ts');
const { sortLocal } = await import('../src/utils/lists.ts');
const { device } = (await import('react-native')) as unknown as { device: { granted: boolean; answer: string } };
const { music } = (await import('expo')) as unknown as { music: { files: unknown[]; fail: boolean } };

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);
const file = (folder: string, fileName: string, title: string | null, artist: string | null, sec: number, more = {}) => ({
  uri: `content://media/external/audio/media/${fileName}`, title, artist, album: null, artworkUrl: 'content://art/1', durationMs: sec * 1000, trackNo: 0, fileName, folder, ...more,
});
music.files = [
  file('Music/ABBA/', '10.mp3', 'Waterloo', 'ABBA', 168, { album: 'Waterloo', trackNo: 1 }),
  file('Music/ABBA/', '2.mp3', 'Honey, Honey', 'ABBA', 175, { album: 'Waterloo', trackNo: 10 }),
  file('Music/ABBA/', '3.mp3', 'Dance', 'ABBA', 175, { album: 'Waterloo', trackNo: 2 }),
  file('Download/', 'aufnahme.mp3', null, null, 0),
  file('WhatsApp/', 'ton.mp3', 'Sprachnachricht', null, 12),
];
const yt = (title: string, artist: string, durationSec?: number): UnifiedItem => ({
  id: `yt:${title}`, type: 'track', source: 'yt', title, artist, durationSec, isLive: false, isExplicit: false, isOfficial: true,
});
const titles = (items: UnifiedItem[]) => items.map((i) => i.title);

await scanLocalMusic();
assert.deepEqual(await searchLocalMusic('abba'), [], 'ohne Berechtigung wird nichts gelesen');
device.answer = 'never_ask_again';
assert.equal(await requestLocalMusic(), 'blocked');
device.answer = 'denied';
assert.equal(await requestLocalMusic(), 'denied');
device.answer = 'granted';
assert.equal(await requestLocalMusic(), 'granted');
ok('Berechtigung: verweigert, gesperrt, erteilt');

const all = await searchLocalMusic('');
assert.deepEqual(titles(all), ['Waterloo', 'Honey, Honey', 'Dance', 'aufnahme.mp3'], 'ohne Sprachnachricht, ohne Titel gilt der Dateiname');
assert.equal(all[0].id, 'local:Music/ABBA/10.mp3');
assert.equal(all[3].durationSec, undefined);
assert.deepEqual(titles(await getProvider('local')!.search('  ÁBBA water')), ['Waterloo', 'Honey, Honey', 'Dance']);
assert.deepEqual(titles(await searchLocalMusic('abba honey')), ['Honey, Honey']);
assert.deepEqual(titles(sortLocal(all, 'album', 'name')).slice(0, 3), ['Waterloo', 'Dance', 'Honey, Honey']);
assert.deepEqual(sortLocal(all, 'folder', 'name').map((t) => t.fileName), ['aufnahme.mp3', '2.mp3', '3.mp3', '10.mp3']);
assert.deepEqual(titles(sortLocal(all, 'title', 'nameDesc')), ['Waterloo', 'Honey, Honey', 'Dance', 'aufnahme.mp3']);
ok('Einlesen, Suche, Sortierung nach Titel, Album (Titelnummer) und Ordner');

// Derselbe Song liegt auf dem Handy → Datei statt Stream; Ähnliches nicht
assert.equal((await findLocalFile(yt('Waterloo (Official Video)', 'ABBA', 170)))?.title, 'Waterloo');
assert.equal(await findLocalFile(yt('Waterloo', 'ABBA', 300)), undefined);
assert.equal(await findLocalFile(yt('Waterloo (Live)', 'ABBA', 168)), undefined);
assert.equal(await findLocalFile(yt('Waterloo', 'Karaoke Stars', 168)), undefined);
assert.equal(await findLocalFile({ ...yt('Waterloo', 'ABBA', 168), type: 'album' }), undefined);
const result = await StreamResolver.resolve(yt('Waterloo', 'ABBA', 168), { offlineOnly: true });
assert.deepEqual([result.stream.url, result.stream.source, result.attemptKey], ['content://media/external/audio/media/10.mp3', 'local', 'local:datei']);
await assert.rejects(StreamResolver.resolve(all[1], { offlineOnly: true, exclude: new Set(['local:datei']) }), /keine abspielbare Quelle/);
await AudioPlayerService.playItems(all, 1);
await new Promise((r) => setTimeout(r, 20));
assert.equal(playerStore.get().nowPlaying?.badge, 'LOKAL');
ok('Abspielen: Datei hat Vorrang vor dem Stream, Kürzel LOKAL');

// Datei in einen anderen Ordner verschoben: Playlist-Einträge finden sie über Titel und Künstler
const old = all[1];
music.files = [file('Music/Neu/', 'honey.mp3', 'Honey, Honey', 'ABBA', 175)];
assert.equal(await scanLocalMusic(), null);
assert.equal((await findLocalFile(old))?.folder, 'Music/Neu/');
music.fail = true;
assert.equal(await scanLocalMusic(), 'kaputt');
assert.equal((await searchLocalMusic('')).length, 1, 'nach einem Fehler gilt der letzte Stand');
music.fail = false;
device.granted = false;
await scanLocalMusic();
assert.deepEqual(await searchLocalMusic(''), []);
ok('Neu einlesen: verschobene Datei, Fehler, entzogene Berechtigung');

// 20.000 Dateien: Der Abgleich läuft vor jedem Song
device.granted = true;
music.files = Array.from({ length: 20_000 }, (_, i) => file('M/', `${i}.mp3`, `Titel Nummer ${i}`, `Band ${i % 500}`, 120 + (i % 240)));
await scanLocalMusic();
const t0 = performance.now();
await findLocalFile(yt('Gibt es nicht', 'Niemand', 200));
console.log(`  (Abgleich mit 20.000 Dateien: ${Math.round(performance.now() - t0)} ms am Rechner)`);

console.log(`Alle ${n} Tests für lokale Musik bestanden.`);
process.exit(0);
