// Selbsttest für die Entdecken-Kacheln: `node scripts/check-discover.mts` (ohne Netz, fetch wird ersetzt)
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { PlayedSong } from '../src/database/libraryRepo.ts';
import type { UnifiedItem } from '../src/types/UnifiedItem.ts';

const { easterSunday, isInSeason } = await import('../src/config/seasons.ts');
const { DISCOVER, visibleSections } = await import('../src/config/discover.ts');
const { getPersonalItems, pickFromHistory, topArtists } = await import('../src/services/personalTiles.ts');
const { loadDiscoverTile, readyPersonalTiles } = await import('../src/services/DiscoverService.ts');
const { getPlayedSongs } = await import('../src/database/libraryRepo.ts');
const { recordPlay, recordSkip } = await import('../src/database/trackRepo.ts');
const { getProvider } = await import('../src/providers/index.ts');
const { countLabel } = await import('../src/types/UnifiedItem.ts');

const item = (id: string, more: Partial<UnifiedItem> = {}): UnifiedItem => ({
  id, type: 'track', source: 'yt', title: id, artist: 'Künstler', durationSec: 200, isLive: false, isExplicit: false, ...more,
});
const tile = (id: string) => DISCOVER.flatMap((s) => s.tiles).find((t) => t.id === id)!;

// ── Saison ──────────────────────────────────────────────────
for (const [y, m, d] of [[2024, 3, 31], [2025, 4, 20], [2026, 4, 5], [2027, 3, 28], [2038, 4, 25]]) {
  assert.equal(easterSunday(y).toDateString(), new Date(y, m - 1, d).toDateString(), `Ostern ${y}`);
}
const on = (y: number, m: number, d: number) =>
  (['weihnachten', 'silvester', 'karneval', 'sommer', 'halloween'] as const).filter((s) => isInSeason(s, new Date(y, m - 1, d, 23, 59)));
assert.deepEqual(on(2026, 11, 30), []);
assert.deepEqual(on(2026, 12, 1), ['weihnachten']);
assert.deepEqual(on(2026, 12, 26), ['weihnachten']);
assert.deepEqual(on(2026, 12, 27), ['silvester']);
assert.deepEqual(on(2027, 1, 1), ['silvester', 'karneval']);
assert.deepEqual(on(2027, 1, 2), ['karneval']);
assert.deepEqual(on(2027, 2, 10), ['karneval'], 'Aschermittwoch 2027 gehört noch dazu');
assert.deepEqual(on(2027, 2, 11), []);
assert.deepEqual(on(2026, 2, 18), ['karneval']);
assert.deepEqual(on(2026, 2, 19), []);
assert.deepEqual([on(2026, 5, 31), on(2026, 6, 1), on(2026, 8, 31), on(2026, 9, 1)], [[], ['sommer'], ['sommer'], []]);
assert.deepEqual([on(2026, 9, 30), on(2026, 10, 31), on(2026, 11, 1)], [[], ['halloween'], []]);

// ── Abschnitte ──────────────────────────────────────────────
const ids = DISCOVER.flatMap((s) => s.tiles.map((t) => t.id));
assert.equal(new Set(ids).size, ids.length, 'jede Kachel-ID nur einmal');
const december = visibleSections(new Date(2026, 11, 12), new Set(['dein-mix']));
assert.equal(december[0].title, 'Saisonal');
assert.deepEqual(december[0].tiles.map((t) => t.id), ['weihnachten']);
assert.deepEqual(december[1].tiles.map((t) => t.id), ['dein-mix']);
const march = visibleSections(new Date(2026, 2, 12), new Set());
assert.deepEqual(march.map((s) => s.title), ['Charts', 'Neu', 'Stimmungen', 'Anlässe', 'Jahrzehnte', 'Genres', 'Besondere Inhalte']);
assert.equal(countLabel([item('a'), item('b', { type: 'mix' })]), '2 Titel');
assert.equal(countLabel([item('a', { type: 'podcast' }), item('b', { type: 'podcast' })]), '2 Podcasts');
assert.equal(countLabel([item('a', { type: 'audiobook' })]), '1 Hörbuch');

// ── Persönliche Kacheln (reine Auswahl) ─────────────────────
const DAY = 86_400_000;
const now = Date.now();
const played = (n: number, plays: number, daysAgo: number, artist = (i: number) => `K${i}`): PlayedSong[] =>
  Array.from({ length: n }, (_, i) => ({ item: item(`yt:${plays}-${daysAgo}-${i}`, { artist: artist(i) }), plays, lastPlayedAt: now - daysAgo * DAY }));
assert.deepEqual(pickFromHistory('top', played(9, 5, 1), 50), [], 'zu wenig Songs → unsichtbar');
assert.deepEqual(pickFromHistory('top', played(30, 1, 1), 50), [], 'einmal gehört reicht nicht');
assert.equal(pickFromHistory('top', played(80, 2, 1), 50).length, 50);
assert.deepEqual(pickFromHistory('rediscover', played(20, 5, 59), 50, now), []);
assert.equal(pickFromHistory('rediscover', [...played(20, 5, 1), ...played(10, 3, 61), ...played(10, 2, 90)], 50, now).length, 10);
assert.deepEqual(pickFromHistory('mix', played(60, 3, 1, () => 'Nur Einer'), 50), [], 'höchstens drei Songs je Künstler');
const mix = pickFromHistory('mix', played(100, 3, 1, (i) => `K${i % 25}`), 50);
assert.equal(mix.length, 50);
assert.ok(Math.max(...Object.values(Object.groupBy(mix, (m) => m.artist)).map((g) => g!.length)) <= 3);
assert.deepEqual(topArtists(played(2, 9, 1)), [], 'zwei Künstler sind zu wenige');
assert.deepEqual(
  topArtists([...played(1, 9, 1, () => 'Ed Sheeran, Beyoncé'), ...played(1, 8, 1, () => 'Die Ärzte'), ...played(3, 1, 1, () => 'die ärzte'), ...played(1, 3, 1, () => 'Nena')]),
  ['Die Ärzte', 'Ed Sheeran', 'Nena'],
);

// ── Mit Datenbank und Netz-Ersatz ───────────────────────────
const requests: string[] = [];
let offline = false;
globalThis.fetch = (async (input: string) => {
  const url = new URL(input);
  requests.push(url.pathname);
  if (offline) throw new Error('offline');
  const artist = /^\/artist\/(\d+)\/albums/.exec(url.pathname)?.[1];
  const day = (ago: number) => new Date(now - ago * DAY).toISOString().slice(0, 10);
  if (url.pathname === '/search/artist') {
    const name = url.searchParams.get('q')!;
    return Response.json({ data: [{ id: 99, name: `${name} Tribute` }, { id: 'ABC'.indexOf(name) + 1, name }] });
  }
  if (artist) {
    const album = (n: number, ago: number) => ({ id: Number(artist) * 10 + n, title: `Album ${artist}${n}`, release_date: day(ago) });
    return Response.json({ data: [album(1, 400), album(2, Number(artist)), album(3, -20)] });
  }
  if (url.pathname === '/0.2/category') {
    const show = (id: number, more = {}) => ({ id, title: `Sendung &amp; ${id}`, author: 'ARD', language: 'de', lastpub: day(3), rank: id, ...more });
    return Response.json({ data: { podcasts: [show(1), show(2), show(3, { language: 'en' }), show(4, { lastpub: day(500) }), show(5, { title: null })] } });
  }
  return new Response('', { status: 404 });
}) as typeof fetch;

assert.equal((await readyPersonalTiles()).size, 0, 'ohne Verlauf keine persönliche Kachel');
assert.equal(requests.length, 0, 'und keine Anfrage ins Netz');

for (const artist of ['A', 'B', 'C']) for (let i = 0; i < 4; i++) await recordPlay(item(`yt:${artist}${i}`, { artist }));
await recordPlay(item('yt:weg', { artist: 'A' }));
await recordSkip(item('yt:weg', { artist: 'A' }));
await recordPlay(item('radiobrowser:x', { type: 'station', source: 'radiobrowser' }));
assert.equal((await getPlayedSongs()).length, 12, 'Übersprungenes und Sender zählen nicht');
const releases = await getPersonalItems('newReleases', 50);
assert.deepEqual(releases.map((r) => [r.title, r.artist, r.type, r.source]), [
  ['Album 12', 'A', 'album', 'deezer'],
  ['Album 22', 'B', 'album', 'deezer'],
  ['Album 32', 'C', 'album', 'deezer'],
], 'nur die letzten 90 Tage, nichts Künftiges, neueste zuerst');
assert.equal((await loadDiscoverTile(tile('neu-von-deinen'))).length, 3);
offline = true;
requests.length = 0;
assert.equal((await loadDiscoverTile(tile('neu-von-deinen'))).length, 3);
assert.equal(requests.length, 0, 'kommt aus dem Zwischenspeicher');
await assert.rejects(getPersonalItems('newReleases', 50), /offline/);
offline = false;

// Kinderhörspiele: deutsch, aktiv, mit Titel, beliebteste zuerst.
assert.deepEqual((await loadDiscoverTile(tile('kinder-hoerspiele'))).map((p) => [p.id, p.title, p.type]), [
  ['fyyd:show:2', 'Sendung & 2', 'podcast'],
  ['fyyd:show:1', 'Sendung & 1', 'podcast'],
]);
// Kinderlieder: mehrere Suchen reihum gemischt, ohne Doppelte; eine ausgefallene Suche stört nicht.
const yt = getProvider('yt')!;
yt.search = async (q) => {
  if (q.startsWith('Volker')) throw new Error('offline');
  return [item(`yt:${q[0]}1`), item('yt:gleich'), item(`yt:${q[0]}2`)];
};
assert.deepEqual((await loadDiscoverTile(tile('kinderlieder'))).map((i) => i.id), ['yt:R1', 'yt:S1', 'yt:L1', 'yt:D1', 'yt:gleich', 'yt:R2', 'yt:S2', 'yt:L2', 'yt:D2']);

console.log('discover: ok');
process.exit(0);
