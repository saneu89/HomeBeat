// Selbsttest für Textvergleich und Senderliste: `node scripts/check-radio.mts` (ohne Netz, fetch wird ersetzt)
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import type { Station } from '../src/providers/radiobrowser.ts';

const { foldText, normalizeQuery } = await import('../src/services/matching.ts');
const { cleanStations, stationKey, stationPager, stationTotal } = await import('../src/providers/radiobrowser.ts');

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
  stationuuid: `u${n}`, name, url_resolved: `https://s/${n++}`, favicon: '', tags: 'pop,rock', country: 'Germany', countrycode: 'DE',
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
  return Response.json(db.slice(offset, offset + Number(p.get('limit'))));
}) as typeof fetch;

const all = async (pager: ReturnType<typeof stationPager>) => {
  const names: string[] = [];
  for (let r = await pager.next(); !r.done; r = await pager.next()) names.push(...r.value.map((i) => i.title));
  return names;
};
const none = async () => [];
const filter = { name: '', country: 'DE', tag: '' };
const num = (i: number) => String(i).padStart(3, '0');

// Der Server sortiert Sonderzeichen und Ziffern vor A; hier beginnt die Liste bei A, der Rest folgt nach Z – vollständig.
for (const front of [0, 1, 49, 50, 51, 264, 2000]) {
  for (const letters of [0, 1, 50, 120]) {
    db = [
      ...Array.from({ length: front }, (_, i) => station(`${i % 2 ? '1' : '- '}${num(i)} Vorne`)),
      ...Array.from({ length: letters }, (_, i) => station(`Antenne ${num(i)}`)),
    ];
    requests.length = 0;
    const names = await all(stationPager({ ...filter, tag: `t${front}-${letters}` }, 'name', none));
    const label = `${front} vorne, ${letters} Buchstaben`;
    assert.deepEqual(names, [...db.slice(front), ...db.slice(0, front)].map((s) => s.name), label);
    assert.ok(requests.every((r) => Number(r.searchParams.get('limit')) <= 50), label);
  }
}
// Nach einem Fehler lädt next() dieselbe Seite noch einmal, nichts fehlt.
{
  db = Array.from({ length: 70 }, (_, i) => station(`Antenne ${num(i)}`));
  const pager = stationPager(filter, 'name', none);
  assert.equal(((await pager.next()).value ?? []).length, 50);
  failNext = true;
  await assert.rejects(pager.next());
  assert.equal((await all(pager)).length, 20);
}
// Zuletzt gehört: gehörte Sender (passend zum Filter) zuerst, danach A–Z ohne Wiederholung.
{
  db = [station('Alpha'), station('Beta'), station('Gamma', { tags: 'jazz' }), station('Wien FM', { countrycode: 'AT' })];
  const ids = db.map((s) => `radiobrowser:${s.stationuuid}`);
  const names = await all(stationPager({ ...filter, tag: 'rock' }, 'recent', async () => [ids[1], ids[2], ids[3]]));
  assert.deepEqual(names.slice(0, 2), ['Beta', 'Alpha']);
}
// Suchtext wird normalisiert und mit Land/Genre kombiniert; Gesamtzahl nur ohne Suchtext und Genre.
{
  requests.length = 0;
  await stationPager({ name: ' ROCK  Antenne', country: 'DE', tag: 'rock' }, 'popular', none).next();
  const p = requests[0].searchParams;
  assert.deepEqual([p.get('name'), p.get('countrycode'), p.get('tag'), p.get('order')], ['rock antenne', 'DE', 'rock', 'clickcount']);
  assert.equal(await stationTotal(filter), 6634);
  assert.equal(await stationTotal({ ...filter, name: 'swr' }), null);
}

console.log('radio: ok');
