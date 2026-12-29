// Selbsttest für Plan v9.0, Paket A: letzte Suchen (20er-Grenze, nach oben rücken, löschen), „Was ist neu“ nur einmal,
// private Sitzung ohne Verlauf. `node scripts/check-privacy-updates.mts` – echtes SQLite im Speicher.
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';

const { addRecentSearch, listRecentSearches, deleteRecentSearch, clearRecentSearches, clearHistory, MAX_RECENT_SEARCHES } = await import(
  '../src/database/searchRepo.ts'
);
const { unseenEntries, pendingWhatsNew, markWhatsNewSeen } = await import('../src/services/whatsNew.ts');
const { CHANGELOG } = await import('../src/config/changelog.ts');
const { getDb } = await import('../src/database/db.ts');

const ok = (n: number, text: string) => console.log(`✓ ${n} ${text}`);
const queries = async () => (await listRecentSearches()).map((r) => r.query);

// ── 1 Letzte Suchen ─────────────────────────────────────────
for (let i = 1; i <= 21; i++) await addRecentSearch(`Suche ${i}`);
let list = await queries();
assert.equal(list.length, MAX_RECENT_SEARCHES);
assert.equal(MAX_RECENT_SEARCHES, 20);
assert.equal(list[0], 'Suche 21');
assert.ok(!list.includes('Suche 1'), 'die älteste fällt weg');
await addRecentSearch('  SUCHE   5 ');
list = await queries();
assert.equal(list.length, 20, 'erneut gesucht → nicht doppelt');
assert.equal(list[0], 'SUCHE 5', 'rückt nach oben, neueste Schreibweise');
assert.equal(list.filter((q) => q.toLowerCase() === 'suche 5').length, 1);
await addRecentSearch('   ');
assert.equal((await queries()).length, 20, 'leere Suche wird nicht gespeichert');
await deleteRecentSearch((await listRecentSearches())[0].key);
assert.equal((await queries())[0], 'Suche 21');
await clearRecentSearches();
const artist = { id: 'yt:artist:x', type: 'artist' as const, title: 'System of a Down', artist: '', source: 'yt' as const, artworkUrl: 'https://b/1.jpg', isLive: false, isExplicit: false };
await addRecentSearch(artist);
await addRecentSearch('System of a Down');
await addRecentSearch({ ...artist, id: 'deezer:artist:1', title: 'SYSTEM OF A DOWN', source: 'deezer' });
const saved = await listRecentSearches();
assert.deepEqual(saved.map((r) => [r.query, r.item?.type, r.item?.artworkUrl]), [['SYSTEM OF A DOWN', 'artist', 'https://b/1.jpg'], ['System of a Down', undefined, undefined]], 'Künstler einmal, Text eigener Eintrag');
await clearRecentSearches();
assert.deepEqual(await queries(), []);
ok(1, 'Letzte Suchen: höchstens 20, neueste oben, ohne Doppelte, einzeln und komplett löschbar');

// ── 2 „Was ist neu“ ─────────────────────────────────────────
const log = [
  { id: 'c', date: '', title: 'C', items: ['Neu: c'] },
  { id: 'b', date: '', title: 'B', items: ['Neu: b'] },
  { id: 'a', date: '', title: 'A', items: ['Neu: a'] },
];
assert.deepEqual(unseenEntries(log, 'a').map((e) => e.id), ['c', 'b'], 'alles seit dem zuletzt gesehenen');
assert.deepEqual(unseenEntries(log, 'c'), []);
assert.deepEqual(unseenEntries(log, null).map((e) => e.id), ['c'], 'nie gesehen → nur der neueste');
assert.deepEqual(unseenEntries(log, 'gelöscht').map((e) => e.id), ['c']);

const first = await pendingWhatsNew();
assert.ok(first && first.entries[0].id === CHANGELOG[0].id, 'nach dem Update erscheint das Fenster');
await markWhatsNewSeen(first);
assert.equal(await pendingWhatsNew(), null, 'danach nicht noch einmal');
assert.equal(new Set(CHANGELOG.map((e) => e.id)).size, CHANGELOG.length, 'jede id nur einmal');
for (const e of CHANGELOG) for (const item of e.items) assert.match(item, /^(Neu|Besser|Behoben): \S/, item);
ok(2, '„Was ist neu“: nur neue Einträge, nur einmal; Einträge mit Neu/Besser/Behoben');

// ── 3 Private Sitzung ───────────────────────────────────────
const { privateSession } = await import('../src/services/privacy.ts');
const { AudioPlayerService } = await import('../src/services/AudioPlayerService.ts');
const { StreamResolver } = await import('../src/services/StreamResolver.ts');
StreamResolver.resolve = (async (item: unknown) => ({
  stream: { url: 'https://example.org/a.m4a', source: 'yt', via: 'Test', isLocal: true, expiresAt: Date.now() + 1e6 },
  attemptKey: 'test',
  failures: [],
  playedItem: item,
})) as never;
const db = await getDb();
const history = async () => (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM history'))?.n ?? 0;
const song = (id: string) => ({ id: `yt:${id}`, type: 'track', source: 'yt', title: id, artist: 'X', isLive: false, isExplicit: false }) as const;
privateSession.set(true);
await AudioPlayerService.playItems([song('privat')]);
await new Promise((r) => setTimeout(r, 50));
assert.equal(await history(), 0, 'private Sitzung: nichts im Verlauf');
privateSession.set(false);
await AudioPlayerService.playItems([song('normal')]);
await new Promise((r) => setTimeout(r, 50));
assert.equal(await history(), 1);
await clearHistory();
assert.equal(await history(), 0);
ok(3, 'Private Sitzung speichert keinen Verlauf; „Verlauf löschen“');

console.log('Alle 3 Tests für Paket A bestanden.');
process.exit(0);
