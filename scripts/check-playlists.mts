// Selbsttest für eigene Playlists (Anlegen, Hinzufügen, Entfernen, Umbenennen, Löschen): `node scripts/check-playlists.mts`
// Läuft gegen echtes SQLite (node:sqlite) mit allen Migrationen der App; expo-sqlite wird durch scripts/expo-sqlite-stub.mts ersetzt.
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { UnifiedItem } from '../src/types/UnifiedItem.ts';

const repo = await import('../src/database/playlistRepo.ts');
const { getDb } = await import('../src/database/db.ts');
const { MIGRATIONS, migrate } = await import('../src/database/migrations.ts');
const { openDatabaseAsync } = await import('expo-sqlite');
const { playlistImages } = await import('../src/services/designImage.ts');
const { exportLibrary, importLibrary } = await import('../src/database/backupRepo.ts');
const { File } = await import('expo-file-system');
const { queueDownloads, updateDownload } = await import('../src/database/downloadRepo.ts');
const { offlineText } = await import('../src/utils/offlineText.ts');
const { findLibraryTracks, getLibraryCounts } = await import('../src/database/libraryRepo.ts');

const song = (id: string, title: string): UnifiedItem => ({
  id: `yt:${id}`,
  type: 'track',
  source: 'yt',
  title,
  artist: 'System of a Down',
  durationSec: 200,
  isLive: false,
  isExplicit: false,
});
const a = song('a', 'Chop Suey!');
const b = song('b', 'Toxicity');
const c = song('c', 'Aerials');

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);

// Anlegen mit Songs, Symbol und Namen
const p1 = await repo.createPlaylist('  Sonntagsfrühstück  ', '🏡', [a, b]);
assert.equal(p1.name, 'Sonntagsfrühstück');
assert.equal(p1.songCount, 2);
assert.deepEqual(await repo.getPlaylist(p1.id), { id: p1.id, name: 'Sonntagsfrühstück', icon: '🏡', coverKind: 'icon', coverImage: null, art: { uri: undefined, icon: '🏡' }, firstCover: undefined, songCount: 2, downloadable: 2, offline: 0, saving: 0 });
assert.deepEqual((await repo.getPlaylistEntries(p1.id)).map((e) => e.item.title), ['Chop Suey!', 'Toxicity']);
ok('Anlegen mit Name, Symbol und Songs');

// Leerer Name → „Meine Playlist #<n>“, ohne Songs; neueste steht oben
const p2 = await repo.createPlaylist('', '🎶');
assert.equal(p2.name, 'Meine Playlist #2');
assert.equal(p2.songCount, 0);
assert.deepEqual((await repo.listPlaylists()).map((p) => p.name), ['Meine Playlist #2', 'Sonntagsfrühstück']);
assert.equal((await getLibraryCounts()).playlists, 2);
ok('Leerer Name → „Meine Playlist #2“, neueste zuerst, Zähler 2');

// Hinzufügen: ans Ende, Doppelte übersprungen
assert.equal(await repo.addToPlaylist(p1.id, [c, a]), 1);
assert.equal(await repo.addToPlaylist(p1.id, [a]), 0);
assert.deepEqual((await repo.getPlaylistEntries(p1.id)).map((e) => e.item.title), ['Chop Suey!', 'Toxicity', 'Aerials']);
assert.equal((await repo.getPlaylist(p1.id))?.songCount, 3);
ok('Hinzufügen hängt ans Ende an, Doppelte werden übersprungen');

// Bibliothekssuche für die Vorschläge: Groß-/Kleinschreibung und Akzente egal, Sonderzeichen harmlos
const aerzte = await repo.createPlaylist('Ärzte', '🎶', [{ ...song('d', 'Westerland'), artist: 'Die Ärzte' }]);
for (const w of ['ärzte', 'ÄRZTE', 'arzte']) assert.deepEqual((await findLibraryTracks(w)).map((t) => t.title), ['Westerland'], w);
for (const w of ['system', 'SYSTEM', 'Down']) assert.equal((await findLibraryTracks(w)).length, 3, w);
assert.deepEqual(await findLibraryTracks('%'), []);
await repo.deletePlaylist(aerzte.id);
ok('Bibliothek durchsuchen unabhängig von Groß-/Kleinschreibung und Akzenten');

// Reihenfolge per Ziehen
const ids = (await repo.getPlaylistEntries(p1.id)).map((e) => e.entryId);
await repo.setPlaylistOrder([ids[2], ids[0], ids[1]]);
assert.deepEqual((await repo.getPlaylistEntries(p1.id)).map((e) => e.item.title), ['Aerials', 'Chop Suey!', 'Toxicity']);
assert.equal(await repo.addToPlaylist(p1.id, [song('e', 'Sugar')]), 1);
assert.equal((await repo.getPlaylistEntries(p1.id)).at(-1)?.item.title, 'Sugar');
await repo.removeFromPlaylist((await repo.getPlaylistEntries(p1.id)).at(-1)!.entryId);
await repo.setPlaylistOrder(ids);
ok('Reihenfolge ändern, Neues kommt weiter ans Ende');

// Entfernen eines Songs
const toxicity = (await repo.getPlaylistEntries(p1.id))[1];
await repo.removeFromPlaylist(toxicity.entryId);
assert.deepEqual((await repo.getPlaylistEntries(p1.id)).map((e) => e.item.title), ['Chop Suey!', 'Aerials']);
ok('Song entfernen');

// Umbenennen; leerer Name abgelehnt
await repo.renamePlaylist(p1.id, 'Frühstück');
assert.equal((await repo.getPlaylist(p1.id))?.name, 'Frühstück');
await assert.rejects(repo.renamePlaylist(p1.id, '   '));
ok('Umbenennen, leerer Name wird abgelehnt');

// Löschen: Playlist und Einträge weg, Songs (tracks) bleiben
await repo.deletePlaylist(p1.id);
assert.equal(await repo.getPlaylist(p1.id), null);
const db = await getDb();
assert.deepEqual(await db.getFirstAsync('SELECT COUNT(*) AS n FROM playlist_items WHERE playlist_id = ?', p1.id), { n: 0 });
assert.deepEqual(await db.getFirstAsync('SELECT COUNT(*) AS n FROM tracks'), { n: 5 });
assert.equal((await getLibraryCounts()).playlists, 1);
ok('Löschen entfernt Playlist und Einträge, Songs bleiben');

// Freie Nummer: „#2“ existiert und es gibt 1 Playlist → nächste ist „#3“
assert.equal(await repo.defaultPlaylistName(), 'Meine Playlist #3');
ok('Standardname überspringt vergebene Nummern');

// ── Offline-Stand der Playlists (v9.3, Block 4) ──
{
  const local: UnifiedItem = { ...song('x', 'Datei'), id: 'local:/Musik/a.mp3', source: 'local' };
  const live: UnifiedItem = { ...song('x', 'Sender'), id: 'radiobrowser:x', type: 'station', source: 'radiobrowser', isLive: true };
  const mixed = await repo.createPlaylist('Gemischt', '🎶', [song('o1', 'O1'), song('o2', 'O2'), song('o3', 'O3'), local]);
  const files = await repo.createPlaylist('Nur Dateien', '🎶', [local]);
  const empty = await repo.createPlaylist('Leer', '🎶');
  assert.equal(live.isLive, true);
  await queueDownloads([song('o1', 'O1'), song('o2', 'O2')]);
  await updateDownload('yt:o1', { status: 'done', file_uri: 'file:///o1' });
  const byId = new Map((await repo.listPlaylists()).map((p) => [p.id, p]));
  const pick = (id: number) => { const p = byId.get(id)!; return [p.songCount, p.downloadable, p.offline, p.saving]; };
  assert.deepEqual(pick(mixed.id), [4, 3, 1, 1], 'eigene Datei zählt nicht, einer fertig, einer lädt');
  assert.deepEqual(pick(files.id), [1, 0, 0, 0], 'nur eigene Dateien: kein Zeichen');
  assert.deepEqual(pick(empty.id), [0, 0, 0, 0]);
  assert.equal(offlineText({ total: 3, done: 1, saving: 1 }), 'Wird gespeichert … 1/3');
  assert.equal(offlineText({ total: 24, done: 8, saving: 0 }), '8 von 24 offline');
  assert.equal(offlineText({ total: 3, done: 3, saving: 0 }), null);
  await updateDownload('yt:o2', { status: 'done', file_uri: 'file:///o2' });
  await updateDownload('yt:o3', { status: 'done', file_uri: 'file:///o3' }).catch(() => undefined);
  ok('Offline-Stand aller Playlists mit einer Abfrage');
}

// ── Playlist-Bilder (v9.3, Block 5) ──
{
  // Migration 12: 🎶 war die Vorgabe und wird zum Bild des ersten Songs, andere Symbole bleiben.
  const old = await openDatabaseAsync('alt12');
  for (const sql of MIGRATIONS.slice(0, 11)) await old.execAsync(sql);
  await old.execAsync('PRAGMA user_version = 11');
  await old.runAsync("INSERT INTO playlists (name, icon, created_at, updated_at) VALUES ('A', '🎶', 1, 1), ('B', '🚗', 2, 2)");
  await migrate(old);
  assert.deepEqual(await old.getAllAsync('SELECT icon, cover_kind, cover_image FROM playlists ORDER BY id'), [
    { icon: '🎶', cover_kind: 'first', cover_image: null },
    { icon: '🚗', cover_kind: 'icon', cover_image: null },
  ]);

  const art = (id: string, artworkUrl?: string): UnifiedItem => ({ ...song(id, id), artworkUrl });
  const p = await repo.createPlaylist('Bilder', '🎶', [art('n1'), art('c1', 'https://c/1.jpg'), art('c2', 'https://c/2.jpg')]);
  assert.equal(p.coverKind, 'first');
  assert.deepEqual(p.art, { uri: 'https://c/1.jpg', icon: '🎶' }, 'erster Song ohne Bild → der nächste mit Bild');
  const entries = await repo.getPlaylistEntries(p.id);
  await repo.setPlaylistOrder([entries[2].entryId, entries[0].entryId, entries[1].entryId]);
  assert.equal((await repo.getPlaylist(p.id))!.art.uri, 'https://c/2.jpg', 'folgt der eigenen Reihenfolge');
  await queueDownloads([art('c2', 'https://c/2.jpg')]);
  await updateDownload('yt:c2', { status: 'done', file_uri: 'file:///c2.m4a', artwork_uri: 'file:///c2.jpg' });
  assert.equal((await repo.getPlaylist(p.id))!.art.uri, 'file:///c2.jpg', 'heruntergeladen: gespeichertes Bild (geht offline)');
  assert.deepEqual((await repo.createPlaylist('Leer', '🎶')).art, { uri: undefined, icon: '🎶' });

  await repo.setPlaylistCover(p.id, { kind: 'icon', icon: '👨‍👩‍👧', image: null });
  assert.deepEqual((await repo.getPlaylist(p.id))!.art, { uri: undefined, icon: '👨‍👩‍👧' });
  const jpg = Buffer.from('bild').toString('base64');
  await playlistImages.restore('bild-1.jpg', jpg);
  await repo.setPlaylistCover(p.id, { kind: 'image', icon: '👨‍👩‍👧', image: 'bild-1.jpg' });
  assert.equal((await repo.getPlaylist(p.id))!.art.uri, playlistImages.uri('bild-1.jpg'));
  await playlistImages.restore('bild-2.jpg', jpg);
  await repo.setPlaylistCover(p.id, { kind: 'image', icon: '👨‍👩‍👧', image: 'bild-2.jpg' });
  assert.equal(new File(playlistImages.uri('bild-1.jpg')).exists, false, 'altes Bild beim Wechseln gelöscht');

  // Sicherung: Art, Emoji und Bild; Wiederherstellen legt das Bild wieder ab.
  const backup = await exportLibrary();
  const saved = backup.playlists.find((x) => x.name === 'Bilder')!;
  assert.deepEqual([saved.coverKind, saved.icon, saved.image], ['image', '👨‍👩‍👧', { file: 'bild-2.jpg', data: jpg }]);
  await repo.deletePlaylist(p.id);
  assert.equal(new File(playlistImages.uri('bild-2.jpg')).exists, false, 'Löschen entfernt das Bild');
  await importLibrary(backup);
  const back = (await repo.listPlaylists()).find((x) => x.name === 'Bilder')!;
  assert.deepEqual([back.coverKind, back.icon, back.art.uri], ['image', '👨‍👩‍👧', playlistImages.uri('bild-2.jpg')]);
  // Alte Sicherung ohne Art: wie die Migration.
  await importLibrary({ ...backup, playlists: [{ name: 'Alt', icon: '🔥', createdAt: 5, songs: [] }, { name: 'Alt2', icon: '🎶', createdAt: 6, songs: [] }] });
  const kinds = (await repo.listPlaylists()).filter((x) => x.name.startsWith('Alt')).map((x) => [x.name, x.coverKind]);
  assert.deepEqual(kinds.sort(), [['Alt', 'icon'], ['Alt2', 'first']]);
  ok('Playlist-Bilder: Migration, erster Song, Symbol, eigenes Bild, Sicherung');
}

// ── 1 bis 3 Emojis als Symbol (Teil 3, nach v9.3) ──
{
  const { splitEmojis, isPlaylistIcon, cleanIcon, iconLayout } = await import('../src/utils/playlistCover.ts');
  assert.deepEqual(splitEmojis(' 🔥 🚗 '), ['🔥', '🚗'], 'Leerzeichen fallen weg');
  assert.deepEqual(splitEmojis('👨‍👩‍👧🇩🇪👍🏽'), ['👨‍👩‍👧', '🇩🇪', '👍🏽'], 'Familie, Flagge, Hautton zählen je als eins');
  assert.deepEqual(splitEmojis('❤️'), ['❤️']);
  assert.equal(splitEmojis('🔥🔥🔥🔥'), null, 'höchstens drei');
  for (const bad of ['', '  ', 'a', '🔥a', '12', '🔥 1']) assert.equal(isPlaylistIcon(bad), false, bad);
  assert.equal(cleanIcon(' 🎉 🎄 '), '🎉🎄');
  // Passt in jedes Playlist-Bild: kleinste Liste (32), Liste (38), Auswahl (56), Startseite (100, 132).
  for (const [box, single] of [[32, 17], [38, 17], [56, 28], [100, 44], [132, 44]]) {
    for (const icon of ['🔥', '🔥🚗', '👨‍👩‍👧🇩🇪👍🏽']) {
      const { parts, perRow, fontSize } = iconLayout(icon, box, single);
      const rows = Math.ceil(parts.length / perRow);
      assert.ok(Math.min(parts.length, perRow) * fontSize * 1.3 <= box && rows * fontSize * 1.3 <= box, `${icon} in ${box}`);
      assert.ok(fontSize >= 9, `${icon} in ${box} noch erkennbar (${fontSize})`);
    }
  }
  // Speichern, Liste, Sicherung und Android Auto nehmen das Symbol als Text unverändert.
  const p = await repo.createPlaylist('Drei', '🎉🎄🔥');
  assert.deepEqual([p.coverKind, p.art.icon], ['icon', '🎉🎄🔥']);
  const backup = await exportLibrary();
  assert.equal(backup.playlists.find((x) => x.name === 'Drei')!.icon, '🎉🎄🔥');
  ok('Symbol aus 1–3 Emojis: zusammengesetzte zählen als eins, passt in alle Bilder, übersteht die Sicherung');
}

console.log(`Alle ${n} Playlist-Tests bestanden.`);
