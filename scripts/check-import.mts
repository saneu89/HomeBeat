// Selbsttest für Playlist-Import und Sicherung: `node scripts/check-import.mts` (ohne Netz, echtes SQLite)
import assert from 'node:assert/strict';

import { strToU8, zipSync } from 'fflate';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { UnifiedItem } from '../src/types/UnifiedItem.ts';

const { parseCsv, parseImportFiles, playlistNameFromFile, uniqueName } = await import('../src/services/importParser.ts');
const { matchImports, retryImports } = await import('../src/services/importMatcher.ts');
const { addFavorites } = await import('../src/database/importRepo.ts');
const { createPlaylist, deletePlaylist, getPlaylistEntries, listPlaylists } = await import('../src/database/playlistRepo.ts');
const { getFavoriteStations, getFavoriteTracks } = await import('../src/database/libraryRepo.ts');
const { recordPlay, toggleFavorite } = await import('../src/database/trackRepo.ts');
const { getDb, transaction } = await import('../src/database/db.ts');
const { addRecognized, listRecognized } = await import('../src/database/recognizedRepo.ts');
const { getSetting, setSetting } = await import('../src/database/settingsRepo.ts');
const { parseBackup, pickBackup, restoreBackup, saveBackup } = await import('../src/services/BackupService.ts');
const { getProvider } = await import('../src/providers/index.ts');
const { pickFiles } = await import('../src/services/files.ts');
const { Directory, Paths } = await import('expo-file-system');
const { picker } = (await import('expo-file-system')) as unknown as {
  picker: { files: { uri: string; bytes: Uint8Array; name?: string }[]; saved: { name: string; text: string }[]; cancel: boolean };
};

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);
const file = (name: string, content: string) => ({ name, bytes: strToU8(content) });
const short = (songs: UnifiedItem[]) => songs.map((s) => `${s.artist} – ${s.title}`);

// ── Spotify-Datenexport ─────────────────────────────────────
const track = (trackName: string, artistName: string, albumName = '') => ({
  track: { trackName, artistName, albumName, trackUri: 'spotify:track:x' }, episode: null, localTrack: null, addedDate: '2025-01-01',
});
const playlist1 = {
  playlists: [
    {
      name: 'Sommer 🌞', lastModifiedDate: '2025-07-01', description: null, numberOfFollowers: 0,
      items: [
        track('Über den Wolken', 'Reinhard Mey', 'Live'),
        { track: null, episode: { episodeName: 'Folge 1', showName: 'Podcast' }, localTrack: null },
        { track: null, episode: null, localTrack: { uri: 'spotify:local:x' } },
        track('Toxicity', 'System Of A Down'),
        track('TOXICITY', 'System of a Down'),
        'kaputt',
      ],
    },
    { name: 'Leer', items: [] },
  ],
};
const library = {
  tracks: [{ artist: 'Die Ärzte', album: 'Planet Punk', track: 'Schunder-Song', uri: 'spotify:track:y' }],
  albums: [{ artist: 'X', album: 'Y' }], shows: [], episodes: [],
};
const zip = zipSync({
  'Spotify Account Data/Playlist1.json': strToU8(JSON.stringify(playlist1)),
  'Spotify Account Data/Playlist2.json': strToU8(JSON.stringify({ playlists: [{ name: 'Zweite', items: [track('Aerials', 'System Of A Down')] }] })),
  'Spotify Account Data/YourLibrary.json': strToU8(JSON.stringify(library)),
  'Spotify Account Data/StreamingHistory_music_0.json': strToU8('[{"trackName":"nicht"}]'),
});
const spotify = parseImportFiles([{ name: '', bytes: zip }]);
assert.deepEqual(spotify.playlists.map((p) => [p.name, short(p.songs)]), [
  ['Sommer 🌞', ['Reinhard Mey – Über den Wolken', 'System Of A Down – Toxicity']],
  ['Zweite', ['System Of A Down – Aerials']],
]);
assert.deepEqual(short(spotify.favorites), ['Die Ärzte – Schunder-Song']);
assert.equal(spotify.playlists[0].songs[0].album, 'Live');
assert.equal(parseImportFiles([file('Playlist1.json', JSON.stringify(playlist1))]).playlists.length, 1);
assert.throws(() => parseImportFiles([{ name: 'x.zip', bytes: zipSync({ 'bild.png': strToU8('x') }) }]), /keine Playlists/);
ok('Spotify: ZIP und einzelne JSON-Dateien, ohne Podcasts, lokale Dateien und Doppelte');

// ── CSV ─────────────────────────────────────────────────────
assert.deepEqual(parseCsv('﻿a;b\r\n"x;""y""";"zwei\nZeilen"\r\n\r\n1;2'), [['a', 'b'], ['x;"y"', 'zwei\nZeilen'], ['1', '2']]);
const exportify = parseImportFiles([
  file('Road_Trip.csv', 'Track URI,Track Name,Album Name,Artist Name(s),Release Date,Duration (ms),Popularity\nspotify:track:1,"Hello, Goodbye",1,The Beatles;Ringo,1967,208000,70\n'),
]);
assert.equal(exportify.playlists[0].name, 'Road Trip');
// Playlistname aus dem Dateinamen (Plan v9.0, A1); Doppelte bekommen „(2)“, „(3)“ …
assert.equal(playlistNameFromFile('Download/Meine_Roadtrip-Songs.csv'), 'Meine Roadtrip Songs');
assert.equal(playlistNameFromFile('Hits  2010 - 2020__Top-40.CSV'), 'Hits 2010 - 2020 Top 40');
assert.equal(playlistNameFromFile('Hits Vol. 2'), 'Hits Vol. 2');
assert.equal(playlistNameFromFile('techno_und_co.csv'), 'Techno und co');
assert.equal(parseImportFiles([file('Party_Mix-2026.csv', 'Title,Artist\nA,X\n')]).playlists[0].name, 'Party Mix 2026');
assert.equal(uniqueName('Road Trip', ['road trip', 'Road Trip (2)']), 'Road Trip (3)');
assert.equal(uniqueName('Neu', ['Alt']), 'Neu');
assert.deepEqual(short(exportify.playlists[0].songs), ['The Beatles, Ringo – Hello, Goodbye']);
assert.equal(exportify.playlists[0].songs[0].durationSec, 208);
const tune = parseImportFiles([
  file('My Amazon Music Library.csv', 'Track name,Artist name,Album,Playlist name,Type,ISRC,Amazon - id\nA,X,,Putzen,Playlist,DE123,1\nB,X,,Kochen,Playlist,,2\nC,X,,,Favorite,,3\n,Nena,99,,Album,,4\nD,X,,Putzen,Playlist,,5\n'),
]);
assert.deepEqual(tune.playlists.map((p) => [p.name, short(p.songs)]), [['Putzen', ['X – A', 'X – D']], ['Kochen', ['X – B']]]);
assert.deepEqual(short(tune.favorites), ['X – C']);
assert.equal(tune.playlists[0].songs[0].isrc, 'DE123');
// Android liefert nur eine Adresse mit Nummer; der Name kommt über die Kopie.
{
  const bytes = strToU8('Title,Artist\nA,X\n');
  const nameOf = async (uri: string, name?: string) => {
    picker.files = [{ uri, bytes, name }];
    return parseImportFiles(await pickFiles()).playlists[0].name;
  };
  const msf = 'content://com.android.providers.downloads.documents/document/msf%3A1000000033';
  assert.equal(await nameOf(msf, 'techno_und_co.csv'), 'Techno und co');
  assert.equal(await nameOf(msf, 'sommer 100%.csv'), 'Sommer 100%');
  assert.equal(await nameOf(msf), 'Importierte Playlist');
  assert.equal(await nameOf(msf, 'msf:1000000033'), 'Importierte Playlist');
  assert.equal(await nameOf('content://com.android.externalstorage.documents/document/primary%3ADownload%2Ftechno_und_co.csv'), 'Techno und co');
  assert.equal(new Directory(Paths.cache, 'import').exists, false, 'die Kopie bleibt nicht liegen');
}
// Aus Excel: Semikolon, Windows-1252, deutsche Überschriften, Dauer als Minuten:Sekunden
const excel = Uint8Array.from('Titel;Interpret;Länge\r\nSchön;Die Ärzte;3:45\r\n', (c) => c.charCodeAt(0));
const german = parseImportFiles([{ name: '', bytes: excel }]);
assert.deepEqual([german.playlists[0].name, short(german.playlists[0].songs), german.playlists[0].songs[0].durationSec], ['Importierte Playlist', ['Die Ärzte – Schön'], 225]);
assert.throws(() => parseImportFiles([file('x.csv', 'foo,bar\n1,2')]), /Titel und Künstler/);
assert.throws(() => parseImportFiles([file('x.csv', 'Title,Artist\n')]), /keine Songs/);
assert.throws(() => parseImportFiles([file('x.json', '{"a":')]), /beschädigt/);
assert.throws(() => parseImportFiles([file('x.json', '{"app":"HomeBeat"}')]), /Sicherung/);
ok('CSV: Exportify, TuneMyMusic (mehrere Playlists, Favoriten), Excel mit Semikolon und Umlauten');

// ── Aufnahmen zuordnen ──────────────────────────────────────
const yt = getProvider('yt')!;
for (const p of ['jiosaavn', 'sc', 'audius'] as const) if (getProvider(p)) getProvider(p)!.search = async () => [];
let online = true;
let searches = 0;
const found = (id: string, title: string, artist: string): UnifiedItem => ({
  id: `yt:${id}`, type: 'track', source: 'yt', title, artist, durationSec: 200, artworkUrl: `https://c/${id}`, isLive: false, isExplicit: false, isOfficial: true,
});
const catalog = [found('mey', 'Über den Wolken', 'Reinhard Mey'), found('tox', 'Toxicity', 'System Of A Down'), found('aer', 'Aerials', 'System Of A Down')];
yt.search = async (q) => {
  searches++;
  if (!online) throw new Error('offline');
  return catalog.filter((c) => q.toLowerCase().includes(c.title.toLowerCase()));
};
const summer = await createPlaylist('Sommer', '🎶', [found('tox', 'Toxicity', 'System Of A Down'), ...spotify.playlists[0].songs, spotify.favorites[0], spotify.playlists[1].songs[0]]);
await addFavorites([...spotify.favorites, spotify.playlists[1].songs[0]]);
await recordPlay(spotify.playlists[1].songs[0]);
const ids = async () => (await getPlaylistEntries(summer.id)).map((e) => e.item.id);
assert.equal((await ids()).length, 5);

online = false;
await matchImports();
assert.equal((await ids()).filter((i) => i.startsWith('import:')).length, 4, 'ohne Netz bleibt alles, wie es ist');
assert.ok((await getPlaylistEntries(summer.id)).every((e) => !e.item.unresolved));
online = true;
// Gleichzeitig schreibt der Nutzer: Transaktionen stören sich nicht.
await Promise.all([matchImports(), matchImports(), createPlaylist('Neben', '🎶', [catalog[0]]), createPlaylist('bei', '🎶', [catalog[1]])]);
assert.deepEqual(await ids(), ['yt:tox', 'yt:mey', 'import:die arzte|schunder-song', 'yt:aer'], 'Platz bleibt, Doppeltes fällt weg');
assert.deepEqual((await getPlaylistEntries(summer.id)).map((e) => !!e.item.unresolved), [false, false, true, false]);
assert.equal((await getPlaylistEntries(summer.id))[1].item.artworkUrl, 'https://c/mey');
assert.deepEqual((await getFavoriteTracks()).map((f) => [f.id, !!f.unresolved]), [['import:die arzte|schunder-song', true], ['yt:aer', false]]);
const db = await getDb();
assert.deepEqual(await db.getAllAsync('SELECT track_id FROM history'), [{ track_id: 'yt:aer' }]);
searches = 0;
await matchImports();
assert.equal(searches, 0, 'ohne Quelle markierte Songs werden nicht ständig neu gesucht');
catalog.push(found('sch', 'Schunder-Song', 'Die Ärzte'));
await retryImports();
assert.ok((await ids()).includes('yt:sch'));
ok('Aufnahmen zuordnen: offline, Markierung, erneut suchen, Doppelte, Favoriten, Verlauf');

// ── Sicherung ───────────────────────────────────────────────
const station = (id: string): UnifiedItem => ({
  id: `radiobrowser:${id}`, type: 'station', source: 'radiobrowser', title: `Sender ${id}`, artist: 'Rock', isLive: true, isExplicit: false, streamUrl: `https://s/${id}`,
});
for (const s of ['b', 'a']) await toggleFavorite(station(s));
await setSetting('radioView', '{"sort":"nameDesc"}');
await setSetting('remoteConfig', 'nicht sichern');
const heardAt = Date.now() - 60_000;
await addRecognized({ title: 'Erkannt', artist: 'Band', isrc: 'DE1' }, heardAt);
const before = {
  playlists: await Promise.all((await listPlaylists()).map(async (p) => [p.name, p.icon, (await getPlaylistEntries(p.id)).map((e) => e.item.id)])),
  favorites: await getFavoriteTracks(),
  stations: await getFavoriteStations(),
};
picker.cancel = true;
assert.equal(await saveBackup(), false);
assert.equal(await pickBackup(), null);
picker.cancel = false;
assert.equal(await saveBackup(new Date(2026, 11, 3)), true);
const [saved] = picker.saved;
assert.equal(saved.name, 'HomeBeat-Backup-2026-12-03.json');
assert.ok(!saved.text.includes('nicht sichern'));
picker.files = [{ uri: 'content://x/msf%3A12', bytes: strToU8(saved.text) }];

// Auf demselben Handy: nichts doppelt
assert.deepEqual(await restoreBackup((await pickBackup())!), { playlists: 0, songs: 0, favorites: 0, stations: 0, artists: 0, recognized: 0 });
// Neues Handy: alles weg, dann wiederherstellen
for (const p of await listPlaylists()) await deletePlaylist(p.id);
for (const t of ['favorites', 'favorite_stations', 'history', 'tracks', 'settings', 'recognized']) await db.runAsync(`DELETE FROM ${t}`);
assert.deepEqual(await restoreBackup((await pickBackup())!), { playlists: 3, songs: 6, favorites: 2, stations: 2, artists: 0, recognized: 1 });
assert.deepEqual((await listRecognized()).map((e) => [e.title, e.isrc, e.recognizedAt]), [['Erkannt', 'DE1', heardAt]], '„Erkannt“ mit Datum');
assert.deepEqual(
  {
    playlists: await Promise.all((await listPlaylists()).map(async (p) => [p.name, p.icon, (await getPlaylistEntries(p.id)).map((e) => e.item.id)])),
    favorites: await getFavoriteTracks(),
    stations: await getFavoriteStations(),
  },
  before,
);
assert.equal(await getSetting('radioView'), '{"sort":"nameDesc"}');
ok('Sicherung: speichern, abbrechen, wiederherstellen, zweimal ohne Doppelte');

assert.throws(() => parseBackup('kein json'), /keine HomeBeat-Sicherung/);
assert.throws(() => parseBackup('{"playlists":[]}'), /keine HomeBeat-Sicherung/);
assert.throws(() => parseBackup('{"app":"HomeBeat","backupVersion":2}'), /neueren App-Version/);
const odd = parseBackup(JSON.stringify({
  app: 'HomeBeat', backupVersion: 1, settings: { radioView: 5 },
  items: [{ id: 'boese:1', type: 'track', title: 'x' }, { id: 'yt:1', type: '__proto__', title: 'x' }, { id: 'yt:2', type: 'track', title: 'Gut', artworkUrl: 'file:///etc' }, null, 7],
  playlists: [{ songs: ['yt:1', 'yt:2', 3] }, 'x'], favorites: [{ id: 'fehlt' }, { id: 'yt:2' }], stations: 'x',
}));
assert.deepEqual([odd.items.map((i) => [i.id, i.artworkUrl]), odd.playlists, odd.favorites.length, odd.stations, odd.settings], [
  [['yt:2', undefined]], [{ name: 'Playlist ohne Namen', icon: '🎶', coverKind: undefined, image: undefined, createdAt: 0, songs: ['yt:2'] }], 1, [], {},
]);
ok('Sicherung prüfen: fremde, neuere und beschädigte Dateien');

// Ein Fehler mittendrin hinterlässt nichts Halbes, und danach geht es normal weiter.
const count = (await listPlaylists()).length;
await assert.rejects(transaction(async () => {
  await db.runAsync("INSERT INTO playlists (name, created_at, updated_at) VALUES ('halb', 0, 0)");
  throw new Error('Abbruch');
}), /Abbruch/);
assert.equal((await listPlaylists()).length, count);
await createPlaylist('danach', '🎶', [catalog[0]]);
ok('Transaktion: Fehler macht alles rückgängig');

{
  const wrap = (image: unknown) => parseBackup(JSON.stringify({ app: 'HomeBeat', backupVersion: 1, items: [], playlists: [{ name: 'P', icon: '🎶', coverKind: 'image', image }] })).playlists[0].image;
  assert.deepEqual(wrap({ file: 'bild-5.png', data: 'AA==' }), { file: 'bild-5.png', data: 'AA==' });
  for (const file of ['../bild-5.png', 'bild-5.png/../x', '/sdcard/x.jpg', 'bild-5.exe']) assert.equal(wrap({ file, data: 'AA==' }), undefined, file);
  assert.equal(parseBackup(JSON.stringify({ app: 'HomeBeat', items: [], playlists: [{ name: 'P', coverKind: 'kaputt' }] })).playlists[0].coverKind, undefined);
  ok('Sicherung: Playlist-Bild nur mit schlichtem Dateinamen');
}

console.log(`Alle ${n} Import-Tests bestanden.`);
process.exit(0);
