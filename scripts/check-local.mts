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

// ── Suche: Dateien auf dem Handy bestimmen den Top-Treffer nicht (Plan v9.0, F1) ─────
{
  const { searchAll } = await import('../src/services/AggregatorService.ts');
  const { PROVIDERS } = await import('../src/providers/index.ts');
  const toggle = (id: string, more: object) => Object.assign(PROVIDERS.find((p) => p.id === id)!, more);
  // Nur „Auf diesem Handy“, YouTube Music und Audius; Antworten kommen nach `ms`.
  const answer = (id: string, ms: number, items: UnifiedItem[] | 'hängt') =>
    toggle(id, {
      isAvailable: () => true,
      search: () => (items === 'hängt' ? new Promise(() => undefined) : new Promise((r) => setTimeout(() => r(items), ms))),
    });
  for (const p of PROVIDERS) if (p.id !== 'local') toggle(p.id, { isAvailable: () => false });
  const run = async (query: string) => {
    const tops: (string | undefined)[] = [];
    const end = await searchAll(query, { signal: new AbortController().signal, onUpdate: ({ ranked }) => tops.push(ranked.topHit?.id) });
    return { tops, ranked: end.ranked };
  };
  const official = (title: string, artist: string, sec: number) => ({ ...yt(title, artist, sec), id: `yt:${title}|${artist}` });
  const artist: UnifiedItem = { ...yt('Ed Sheeran', ''), id: 'yt:artist:ed', type: 'artist' };

  device.granted = true;
  music.files = [
    file('Music/', 'p.mp3', 'Perfect', 'Ed Sheeran', 263),
    file('Music/', 's.mp3', 'Shape of You', 'Ed Sheeran', 234),
    // Ohne Künstler-Tag: Titel enthält den Künstler – darf die Künstlersuche nicht kippen.
    ...['Photograph', 'Happier', 'Dive'].map((t) => file('Download/', `${t}.mp3`, `Ed Sheeran - ${t}`, null, 200)),
  ];
  await scanLocalMusic();

  answer('yt', 20, [artist, official('Shape of You', 'Ed Sheeran', 234), official('Perfect', 'Ed Sheeran', 263)]);
  let r = await run('ed sheeran');
  assert.deepEqual(r.tops, [undefined, 'yt:artist:ed'], 'lokale Quelle zuerst: noch kein Top-Treffer, dann der Künstler');
  assert.equal(r.ranked.intent, 'artist');
  assert.deepEqual(r.ranked.items.slice(0, 2).map((i) => i.id), ['yt:Shape of You|Ed Sheeran', 'yt:Perfect|Ed Sheeran']);
  assert.equal(r.ranked.items.filter((i) => i.title === 'Perfect').length, 1, 'Datei und Treffer zusammengefasst');

  // Die Datei einer anderen Band ist kein Grund, die offizielle Fassung von Platz 1 zu verdrängen.
  music.files.push(file('Music/', 'f.mp3', 'Perfect', 'Fairground Attraction', 216));
  await scanLocalMusic();
  answer('yt', 20, [official('Perfect', 'Ed Sheeran', 263), official('Perfect', 'Fairground Attraction', 216), official('Perfect', 'Simple Plan', 280), artist]);
  r = await run('perfect');
  assert.equal(r.ranked.topHit?.id, 'yt:Perfect|Ed Sheeran');
  assert.deepEqual([...r.ranked.localIds!].sort(), ['yt:Perfect|Ed Sheeran', 'yt:Perfect|Fairground Attraction'], 'beide als LOKAL gekennzeichnet');
  assert.ok(!r.ranked.items.some((i) => i.source === 'local' && i.title === 'Perfect'));
  assert.equal((await StreamResolver.resolve(r.ranked.topHit!, { offlineOnly: true })).attemptKey, 'local:datei', 'gespielt wird die Datei');

  // Andere Aufnahme (Dauer weicht ab): eigener Eintrag, aber nicht oben.
  answer('yt', 20, [official('Perfect', 'Ed Sheeran', 320)]);
  r = await run('perfect');
  assert.equal(r.ranked.topHit?.id, 'yt:Perfect|Ed Sheeran');
  assert.ok(r.ranked.items.some((i) => i.id === 'local:Music/p.mp3') && !r.ranked.localIds!.has('yt:Perfect|Ed Sheeran'));

  // YouTube Music fällt aus: Datei oben, aber nicht festgehalten – die nächste Quelle mit dem Song übernimmt.
  toggle('yt', { search: async () => { throw new Error('HTTP 403'); } });
  answer('audius', 20, [{ ...official('Shape of You', 'Ed Sheeran', 300), id: 'audius:1', source: 'audius' }]);
  r = await run('shape of you');
  assert.deepEqual(r.tops.slice(-2), ['local:Music/s.mp3', 'audius:1']);

  // YouTube Music antwortet nie: Nach dem Zeitlimit gibt es trotzdem einen Top-Treffer.
  answer('yt', 0, 'hängt');
  toggle('audius', { isAvailable: () => false });
  const realTimeout = globalThis.setTimeout;
  globalThis.setTimeout = ((fn: () => void, ms?: number) => realTimeout(fn, ms === 10_000 ? 30 : ms)) as typeof setTimeout;
  r = await run('shape of you');
  globalThis.setTimeout = realTimeout;
  assert.deepEqual(r.tops, [undefined, 'local:Music/s.mp3']);
  ok('Suche: Künstler bzw. offizieller Song bleibt Top-Treffer, gleiche Songs zusammengefasst und lokal gespielt');
}

// 20.000 Dateien: Der Abgleich läuft vor jedem Song
device.granted = true;
music.files = Array.from({ length: 20_000 }, (_, i) => file('M/', `${i}.mp3`, `Titel Nummer ${i}`, `Band ${i % 500}`, 120 + (i % 240)));
await scanLocalMusic();
const t0 = performance.now();
await findLocalFile(yt('Gibt es nicht', 'Niemand', 200));
console.log(`  (Abgleich mit 20.000 Dateien: ${Math.round(performance.now() - t0)} ms am Rechner)`);

console.log(`Alle ${n} Tests für lokale Musik bestanden.`);
process.exit(0);
