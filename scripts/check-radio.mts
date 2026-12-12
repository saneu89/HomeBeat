// Selbsttest für Textvergleich und Senderliste: `node scripts/check-radio.mts` (ohne Netz, fetch wird ersetzt)
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { Station } from '../src/providers/radiobrowser.ts';

const { foldText, normalizeQuery } = await import('../src/services/matching.ts');
const { pruneCache } = await import('../src/database/cacheRepo.ts');
const { cleanStations, matchesFilter, NO_FILTER, stationKey, stationPager, stationTotal } = await import('../src/providers/radiobrowser.ts');

// ── Normalisierung ──────────────────────────────────────────
for (const q of ['metallica', 'METALLICA', '  Metallica ']) {
  assert.equal(foldText(q), 'metallica');
  assert.equal(normalizeQuery(q), 'metallica');
}
assert.equal(foldText('System  Of A   Down'), 'system of a down');
assert.equal(normalizeQuery('System  Of A   Down'), 'system of a down');
assert.equal(foldText('MÜNCHEN Straße Café'), 'munchen strasse cafe');
assert.equal(normalizeQuery('Die ÄRZTE'), 'die ärzte'); // Akzente bleiben in der Abfrage („schön“ ≠ „schon“)

// ── Doppelte und defekte Sender ─────────────────────────────
let n = 0;
const station = (name: string, more: Partial<Station> = {}): Station => ({
  stationuuid: `u${n}`, name, url_resolved: `https://s/${n++}`, favicon: '', tags: 'pop,rock', country: 'Germany', countrycode: 'DE', language: 'german', clickcount: 1,
  codec: 'MP3', bitrate: 128, hls: 0, votes: 1, lastcheckok: 1, ssl_error: 0, ...more,
});
assert.equal(stationKey(station('SWR3 | 48k aac')), stationKey(station('swr3')));
assert.equal(stationKey(station('Club FM MP3 192 kbit/s')), stationKey(station('Club FM')));
assert.equal(stationKey(station('SWR4 BW [48 aac]')), stationKey(station('SWR4 BW')));
assert.equal(stationKey(station('DLF | MP3 128')), stationKey(station('DLF')));
assert.notEqual(stationKey(station('SWR3 Rock')), stationKey(station('SWR3')));
assert.notEqual(stationKey(station('Radio 21')), stationKey(station('Radio 24')));
assert.notEqual(stationKey(station('Radio 1')), stationKey(station('Radio 1', { countrycode: 'NL' })));
{
  const seen = new Set<string>();
  const page = [
    station('SWR3', { votes: 8 }),
    station('SWR3', { votes: 20688, stationuuid: 'best' }),
    station('Kaputt', { lastcheckok: 0 }),
    station('Zertifikat', { ssl_error: 1 }),
    station('Ohne Adresse', { url_resolved: '' }),
  ];
  assert.deepEqual(cleanStations(page, seen).map((s) => s.stationuuid), ['best']);
  assert.equal(cleanStations([station('SWR3 AAC')], seen).length, 0, 'auch über Seiten hinweg');
}

// ── Seitenweise laden ───────────────────────────────────────
let db: Station[] = [];
let failNext = false;
const requests: URL[] = [];
globalThis.fetch = (async (input: string) => {
  const url = new URL(input);
  requests.push(url);
  if (failNext) {
    failNext = false;
    return new Response('', { status: 404 });
  }
  const p = url.searchParams;
  if (url.pathname.endsWith('/byuuid')) return Response.json(db.filter((s) => p.get('uuids')!.split(',').includes(s.stationuuid)));
  if (url.pathname.endsWith('/countrycodes/DE')) return Response.json([{ name: 'DE', stationcount: 6634 }]);
  const offset = Number(p.get('offset'));
  let hits = db.filter(
    (s) =>
      (!p.get('countrycode') || s.countrycode === p.get('countrycode')) &&
      s.tags.includes(p.get('tag') ?? '') &&
      s.language.includes(p.get('language') ?? '') &&
      s.bitrate >= Number(p.get('bitrateMin') ?? 0) &&
      foldText(s.name).includes(foldText(p.get('name') ?? '')),
  );
  if (url.pathname.startsWith('/m3u/')) return new Response(`#EXTM3U\n${hits.map((s) => `#RADIOBROWSERUUID:${s.stationuuid}\n#EXTINF:1,${s.name}\n${s.url_resolved}\n\n`).join('')}`);
  if (p.get('order') === 'clickcount') hits = hits.sort((a, b) => b.clickcount - a.clickcount);
  else if (p.get('reverse') === 'true') hits.reverse();
  return Response.json(hits.slice(offset, offset + Number(p.get('limit'))));
}) as typeof fetch;

const all = async (pager: ReturnType<typeof stationPager>) => {
  const names: string[] = [];
  for (let r = await pager.next(); !r.done; r = await pager.next()) names.push(...r.value.map((i) => i.title));
  return names;
};
const none = { recent: async () => [] as string[], favorites: async () => [] as string[] };
const filter = { ...NO_FILTER, country: 'DE' };
const num = (i: number) => String(i).padStart(3, '0');

/** Die Namensliste wird je Auswahl 24 h aufgehoben – für jeden Fall verwerfen. */
const fresh = () => pruneCache('radioindex:', Infinity);

// 0–Z über alle Seiten: Zahlen natürlich sortiert, Sonderzeichen am Anfang egal, keine Sprünge beim Nachladen.
{
  const names = ['0nline', '#1 Hits', 'Radio 2', '2 Live', 'Radio 10', '10 Live', '- Alpha', 'ärzte FM', 'Bob', '(Radio) Bob', 'Zoo', 'Öko FM', 'Oldie'];
  const sorted = ['0nline', '#1 Hits', '2 Live', '10 Live', '- Alpha', 'ärzte FM', 'Bob', 'Öko FM', 'Oldie', 'Radio 2', 'Radio 10', '(Radio) Bob', 'Zoo'];
  db = names.map((name) => station(name));
  assert.deepEqual(await all(stationPager(filter, 'name', none)), sorted);
  requests.length = 0;
  assert.deepEqual(await all(stationPager(filter, 'nameDesc', none)), [...sorted].reverse());
  assert.ok(requests.every((r) => !r.pathname.startsWith('/m3u/')), 'Namensliste kommt beim zweiten Mal aus dem Zwischenspeicher');
  await fresh();

  db = Array.from({ length: 260 }, (_, i) => station(`${i % 3 ? '' : '* '}Sender ${i}`)).reverse();
  assert.deepEqual(await all(stationPager(filter, 'name', none)), [...db].reverse().map((s) => s.name));
  assert.ok(requests.filter((r) => r.pathname.endsWith('/byuuid')).every((r) => r.searchParams.get('uuids')!.split(',').length <= 50));
  await fresh();
}
// Nach einem Fehler lädt next() dieselbe Seite noch einmal, nichts fehlt – auch wenn schon die Namensliste scheitert.
{
  db = Array.from({ length: 70 }, (_, i) => station(`Antenne ${num(i)}`));
  const pager = stationPager(filter, 'name', none);
  failNext = true;
  await assert.rejects(pager.next());
  assert.equal(((await pager.next()).value ?? []).length, 50);
  failNext = true;
  await assert.rejects(pager.next());
  assert.equal((await all(pager)).length, 20);
  await fresh();
}
// Der bessere von zwei doppelten Einträgen steht an seiner eigenen Stelle.
{
  const page = [station('SWR3', { votes: 1 }), station('SWR3 (Extra)'), station('SWR3 [128k]', { votes: 9 })];
  assert.deepEqual(cleanStations(page, new Set()).map((s) => s.name), ['SWR3 (Extra)', 'SWR3 [128k]']);
}
// Zuletzt gehört: gehörte Sender (passend zum Filter) zuerst, danach 0–Z ohne Wiederholung.
{
  db = [station('Alpha'), station('Beta'), station('Gamma', { tags: 'jazz' }), station('Wien FM', { countrycode: 'AT' })];
  const ids = db.map((s) => `radiobrowser:${s.stationuuid}`);
  const names = await all(stationPager({ ...filter, tags: ['rock'] }, 'recent', { ...none, recent: async () => [ids[1], ids[2], ids[3]] }));
  assert.deepEqual(names.slice(0, 2), ['Beta', 'Alpha']);
}
// Suchtext wird normalisiert und mit Land/Genre kombiniert; Gesamtzahl nur ohne Suchtext und Genre.
{
  requests.length = 0;
  await stationPager({ ...filter, name: ' ROCK  Antenne', tags: ['rock'] }, 'popular', none).next();
  const p = requests[0].searchParams;
  assert.deepEqual([p.get('name'), p.get('countrycode'), p.get('tag'), p.get('order')], ['rock antenne', 'DE', 'rock', 'clickcount']);
  assert.equal(await stationTotal(filter), 6634);
  for (const extra of [{ name: 'swr' }, { tags: ['rock'] }, { language: 'german' }, { popular: true }, { highQuality: true }, { favoritesOnly: true }]) {
    assert.equal(await stationTotal({ ...filter, ...extra }), null);
  }
}


// ── Filter und Sortierung (v8.10) ───────────────────────────
db = [
  station('1 Hit', { tags: 'pop', clickcount: 5 }),
  station('Alpha', { tags: 'rock', clickcount: 1, bitrate: 64 }),
  station('Beta', { tags: 'jazz', clickcount: 9, language: 'english' }),
  station('Gamma', { tags: 'jazz,rock', clickcount: 7 }),
  station('Zeta', { tags: 'pop', clickcount: 3, bitrate: 320 }),
];
const idOf = (name: string) => `radiobrowser:${db.find((s) => s.name === name)!.stationuuid}`;
const list = (f: Partial<typeof filter>, order: Parameters<typeof stationPager>[1] = 'name', ids = none) =>
  all(stationPager({ ...filter, ...f }, order, ids));

await fresh();
assert.deepEqual(await list({}, 'nameDesc'), ['Zeta', 'Gamma', 'Beta', 'Alpha', '1 Hit']);
assert.deepEqual(await list({}, 'popular'), ['Beta', 'Gamma', '1 Hit', 'Zeta', 'Alpha']);
// Mehrere Genres = ODER, richtig gemischt und ohne Doppelte (Gamma passt zu beiden).
assert.deepEqual(await list({ tags: ['rock', 'jazz'] }), ['Alpha', 'Beta', 'Gamma']);
assert.deepEqual(await list({ tags: ['rock', 'jazz'] }, 'nameDesc'), ['Gamma', 'Beta', 'Alpha']);
assert.deepEqual(await list({ tags: ['rock', 'pop'] }, 'popular'), ['Gamma', '1 Hit', 'Zeta', 'Alpha']);
assert.deepEqual(await list({ highQuality: true }), ['1 Hit', 'Beta', 'Gamma', 'Zeta']);
assert.deepEqual(await list({ language: 'english' }), ['Beta']);
assert.deepEqual(await list({ popular: true, tags: ['jazz', 'rock'] }), ['Alpha', 'Beta', 'Gamma']);
// Nur Lieblingssender: auch mit weiterem Filter, Suchtext und „Zuletzt gehört“.
const mine = { recent: async () => [idOf('Zeta'), idOf('Beta')], favorites: async () => [idOf('Zeta'), idOf('Alpha')] };
assert.deepEqual(await list({ favoritesOnly: true }, 'name', mine), ['Alpha', 'Zeta']);
assert.deepEqual(await list({ favoritesOnly: true, highQuality: true }, 'name', mine), ['Zeta']);
assert.deepEqual(await list({ favoritesOnly: true, name: 'ALPH' }, 'name', mine), ['Alpha']);
assert.deepEqual(await list({ favoritesOnly: true }, 'recent', mine), ['Zeta', 'Alpha']);
assert.deepEqual(await list({ favoritesOnly: true }, 'name', none), []);
assert.ok(matchesFilter(db[3], { ...filter, tags: ['metal', 'rock'] }) && !matchesFilter(db[3], { ...filter, country: 'AT' }));
// Viele Sender in zwei Genres: alle da, richtig sortiert, seitenweise nachgeladen.
{
  db = Array.from({ length: 260 }, (_, i) => station(`Sender ${num(i)}`, { tags: i % 3 ? 'soul' : 'funk' }));
  assert.deepEqual(await list({ tags: ['soul', 'funk'] }), db.map((s) => s.name));
}

// ── Gespeicherte Ansicht ────────────────────────────────────
const { activeFilters, DEFAULT_VIEW, parseRadioView } = await import('../src/services/radioView.ts');
const view = { filter: { country: 'AT', tags: ['rock', 'jazz'], language: 'german', popular: true, highQuality: true, favoritesOnly: true }, order: 'nameDesc' as const };
assert.deepEqual(parseRadioView(JSON.stringify(view)), view);
for (const bad of [null, '', 'kaputt', 'null', '{}', '{"filter":{"country":"XX","tags":"rock"},"order":"neu"}']) assert.deepEqual(parseRadioView(bad), DEFAULT_VIEW);
assert.equal(parseRadioView('{"filter":{"country":""}}').filter.country, '', '„Alle Länder“ bleibt erhalten');
const chips = activeFilters(view.filter);
assert.deepEqual(chips.map((c) => c.label), ['Österreich', 'Rock', 'Jazz', 'Deutsch', 'Beliebt', 'Ab 128 kbps', 'Lieblingssender']);
assert.deepEqual(chips[1].without.tags, ['jazz']);
assert.deepEqual(activeFilters(chips.reduce((f, c) => ({ ...f, ...activeFilters(f)[0].without }), view.filter)), []);

console.log('radio: ok');
