// Selbsttest für die Rangfolge der Suchtreffer: `node scripts/check-search-ranking.mts`
// Testdaten = echte YouTube-Music-Treffer (Abruf 03.12.2026, gekürzt), in Quellen-Reihenfolge.
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import type { SourceId, UnifiedItem } from '../src/types/UnifiedItem.ts';

const { rankResults } = await import('../src/services/searchRanking.ts');

let n = 0;
const item = (type: UnifiedItem['type'], title: string, artist = '', official = false, source: SourceId = 'yt'): UnifiedItem => ({
  id: `${source}:${n++}`, type, title, artist, source, isOfficial: official, isLive: false, isExplicit: false,
});
const song = (title: string, artist: string, official = false, source?: SourceId) => item('track', title, artist, official, source);
const label = (i: UnifiedItem | undefined) => (i ? `${i.type}:${i.title}|${i.artist}` : 'keiner');
const order = (r: { topHit?: UnifiedItem; items: UnifiedItem[] }) => [r.topHit, ...r.items].filter(Boolean).map(label);
const before = (list: string[], a: string, b: string) => {
  assert.ok(list.indexOf(a) >= 0 && list.indexOf(b) >= 0, `fehlt: ${a} / ${b}`);
  assert.ok(list.indexOf(a) < list.indexOf(b), `${a} sollte vor ${b} stehen:\n  ${list.join('\n  ')}`);
};

// ── „ed sheeran“: Künstlersuche ─────────────────────────────
{
  const items = [
    item('artist', 'Ed Sheeran', '', true),
    song('2step', 'Ed Sheeran', true),
    song('Perfect', 'Ed Sheeran', true),
    item('playlist', 'Ed Sheeran - All Songs', 'Fennetic'),
    song('Shape of You', 'Ed Sheeran', true),
    song('Ed Sheeran Greatest Hits Full Album - Best Songs of Ed Sheeran', 'Rain Melody'),
    song('Afterglow (Performance Video)', 'Ed Sheeran'),
    item('artist', 'Passenger'),
    item('album', 'Play', 'Ed Sheeran'),
    song('Bad Habits (Live)', 'Ed Sheeran', true),
    item('album', '÷ (Deluxe)', 'Ed Sheeran'),
  ];
  const r = rankResults('ed sheeran', items);
  const o = order(r);
  assert.equal(r.intent, 'artist');
  assert.equal(label(r.topHit), 'artist:Ed Sheeran|');
  assert.deepEqual(o.slice(1, 4), ['track:2step|Ed Sheeran', 'track:Perfect|Ed Sheeran', 'track:Shape of You|Ed Sheeran']);
  before(o, 'track:Afterglow (Performance Video)|Ed Sheeran', 'album:Play|Ed Sheeran');
  before(o, 'track:Shape of You|Ed Sheeran', 'track:Bad Habits (Live)|Ed Sheeran'); // Live nicht gesucht
  before(o, 'album:÷ (Deluxe)|Ed Sheeran', 'artist:Passenger|');
}

// ── „get lucky“: Songsuche, Zufallskünstler „Get Lucky“/„lucky“ dürfen nicht gewinnen ──
{
  const items = [
    song('Get Lucky (Radio Edit - feat. Pharrell Williams and Nile Rodgers)', 'Daft Punk, Pharrell Williams, Nile Rodgers', true),
    item('artist', 'Daft Punk'),
    song('Get Lucky', 'MADE IN PLENA', true),
    song('Daft Punk - Get Lucky - Just Dance 2014 *5 STARS!* (Xbox One)', 'MrGaminggalaxy1'),
    song('Daft Punk - Get Lucky (Radio Edit) [Official]', 'Daft Punk'),
    song('Get Lucky (Slowed + Reverb)', 'JKRS', true),
    song('Instant Crush', 'Daft Punk', true),
    item('album', 'Get Lucky', 'Robin Flux'),
    item('artist', 'Get Lucky'),
    item('artist', 'lucky'),
    item('playlist', 'Get Lucky', 'Joerg Dirk Olschewski'),
  ];
  const r = rankResults('get lucky', items);
  const o = order(r);
  assert.equal(r.intent, 'song');
  assert.equal(label(r.topHit), 'track:Get Lucky (Radio Edit - feat. Pharrell Williams and Nile Rodgers)|Daft Punk, Pharrell Williams, Nile Rodgers');
  assert.equal(o[1], 'track:Daft Punk - Get Lucky (Radio Edit) [Official]|Daft Punk'); // gleicher Song, gleicher Künstler
  before(o, 'track:Get Lucky|MADE IN PLENA', 'track:Instant Crush|Daft Punk'); // Versionen vor weiteren Songs
  before(o, 'track:Get Lucky (Slowed + Reverb)|JKRS', 'track:Instant Crush|Daft Punk');
  before(o, 'track:Instant Crush|Daft Punk', 'album:Get Lucky|Robin Flux');
  before(o, 'album:Get Lucky|Robin Flux', 'artist:lucky|');
}

// ── „perfect ed sheeran“: Titel + Künstler ──────────────────
{
  const items = [
    song('Perfect', 'Ed Sheeran'), // Musikvideo
    song('Beyoncé, Ed Sheeran - Perfect Duet (Live) [Subtitulado Español]', 'La Beyoncé'),
    song('Perfect Ed Sheeran Beyoncé', 'Boyce Avenue'),
    song('Perfect', 'Ed Sheeran', true),
    item('artist', 'Ed Sheeran'),
    song('Perfect (Deutsche Version)', 'Voyce', true),
    song('Perfect (Piano Version)', 'Pianella Piano', true),
    song('Best Part of Me (feat. YEBBA)', 'Ed Sheeran', true),
    song('Ed Sheeran - Perfect', 'LatinHype'),
    item('album', 'Perfect - Ed Sheeran (Piano Karaoke)', 'KaraoKeysPH'),
    item('playlist', 'Perfect Ed sheeran', 'marion lator'),
  ];
  const r = rankResults('perfect ed sheeran', items);
  const o = order(r);
  assert.equal(r.intent, 'song');
  assert.equal(o[0], 'track:Perfect|Ed Sheeran');
  assert.equal(r.topHit?.isOfficial, true, 'offizielle Fassung vor dem Musikvideo');
  assert.equal(o[1], 'track:Perfect|Ed Sheeran');
  before(o, 'track:Perfect (Deutsche Version)|Voyce', 'track:Best Part of Me (feat. YEBBA)|Ed Sheeran');
  before(o, 'track:Ed Sheeran - Perfect|LatinHype', 'track:Best Part of Me (feat. YEBBA)|Ed Sheeran');
  before(o, 'track:Best Part of Me (feat. YEBBA)|Ed Sheeran', 'album:Perfect - Ed Sheeran (Piano Karaoke)|KaraoKeysPH');
}

// ── „annenmaykantereit“: Künstler, ein Wort ─────────────────
{
  const items = [
    item('artist', 'AnnenMayKantereit', '', true),
    song('Du tust mir nie mehr weh', 'AnnenMayKantereit', true),
    item('playlist', 'AnnenMayKantereit - Alle Songs', 'AnnenMayKantereit'),
    item('album', 'Schlagschatten', 'AnnenMayKantereit'),
    item('artist', 'Henning May'),
    song('Marie', 'AnnenMayKantereit', true),
    song('Pocahontas (Live)', 'AnnenMayKantereit', true),
    song('Katharina', 'AnnenMayKantereit', true),
  ];
  for (const q of ['annenmaykantereit', 'AnnenMayKantereit', 'annenmay kantereit']) {
    const r = rankResults(q, items);
    const o = order(r);
    assert.equal(r.intent, 'artist', q);
    assert.equal(label(r.topHit), 'artist:AnnenMayKantereit|', q);
    before(o, 'track:Katharina|AnnenMayKantereit', 'track:Pocahontas (Live)|AnnenMayKantereit');
    before(o, 'track:Pocahontas (Live)|AnnenMayKantereit', 'album:Schlagschatten|AnnenMayKantereit');
    before(o, 'album:Schlagschatten|AnnenMayKantereit', 'artist:Henning May|');
  }
}

// ── „the end doors“: Titel + Künstler mit gemeinsamem Wort „the“ ─────
{
  const items = [
    song('THE DOORS: THE END (Live, 1968)', 'postthismusic'),
    song('The End', 'The Doors'),
    song('The End', 'The Doors', true),
    item('artist', 'The Doors'),
    song('The End (Greatest Hits Version)', 'The Doors', true),
    song('The End (Remastered 2009)', 'The Beatles', true),
    song('The End (Live in Vancouver, 1970)', 'The Doors', true),
    song('End At The Door', 'The Drives', true),
    song('Light My Fire', 'The Doors', true),
    item('album', 'The Very Best of the Doors', 'The Doors'),
  ];
  const r = rankResults('the end doors', items);
  const o = order(r);
  assert.equal(r.intent, 'song');
  assert.equal(label(r.topHit), 'track:The End|The Doors');
  assert.equal(r.topHit?.isOfficial, true);
  before(o, 'track:The End (Live in Vancouver, 1970)|The Doors', 'track:Light My Fire|The Doors');
  before(o, 'track:The End (Remastered 2009)|The Beatles', 'track:End At The Door|The Drives');
  before(o, 'track:Light My Fire|The Doors', 'album:The Very Best of the Doors|The Doors');

  // Live gesucht → Live-Fassung ganz oben
  const live = rankResults('the end doors live', items);
  assert.equal(label(live.topHit), 'track:The End (Live in Vancouver, 1970)|The Doors');
}

// ── mehrere Quellen: Bonus, und ein angezeigter Top-Treffer bleibt ──────
{
  const a = song('Shape of You', 'Ed Sheeran', false, 'yt');
  const b = song('Shape of You', 'Ed Sheeran', false, 'sc');
  const c = song('Shape of You', 'Some Cover Band', false, 'yt');
  const r = rankResults('shape of you', [c, a, b]);
  assert.ok(r.topHit === a || r.topHit === b, 'bei zwei Quellen gefunden schlägt den weiter oben stehenden Treffer einer Quelle');

  const first = rankResults('get lucky', [song('Get Lucky', 'Daft Punk', false, 'audius')]);
  const later = song('Get Lucky', 'Daft Punk', true, 'yt');
  const merged = rankResults('get lucky', [...[first.topHit!], later], { pinnedTopId: first.topHit!.id });
  assert.equal(merged.topHit, first.topHit, 'später antwortende Quelle verdrängt den Top-Treffer nicht');
  assert.equal(rankResults('get lucky', [first.topHit!, later]).topHit, later, 'ohne Pin gewinnt die offizielle Fassung');
}

// ── Groß-/Kleinschreibung, Akzente und Leerzeichen egal; Anzeige bleibt im Original ──────
{
  const metallica = [
    item('artist', 'Metallica', '', true),
    song('Nothing Else Matters', 'Metallica', true),
    song('Enter Sandman', 'Metallica', true),
    song('METALLICA BEST OF', 'Some Uploader'),
  ];
  const soad = [
    song('Chop Suey!', 'System Of A Down', true),
    item('artist', 'System Of A Down', '', true),
    song('Toxicity', 'System Of A Down', true),
    item('album', 'Toxicity', 'System Of A Down'),
  ];
  const cases: [string[], UnifiedItem[], string][] = [
    [['metallica', 'METALLICA', '  Metallica ', 'Métallica'], metallica, 'Metallica'],
    [['System Of A Down', 'system of a down', 'SYSTEM  OF A   DOWN'], soad, 'System Of A Down'],
  ];
  for (const [queries, items, name] of cases) {
    const expected = order(rankResults(queries[0], items));
    for (const q of queries) {
      const r = rankResults(q, items);
      assert.equal(r.intent, 'artist', q);
      assert.equal(r.topHit?.title, name, q);
      assert.deepEqual(order(r), expected, q);
    }
  }
}

console.log('search-ranking: ok');

// Doppelte über Quellen zusammenfassen (AggregatorService)
{
  const { mergeDuplicates } = await import('../src/services/searchRanking.ts');
  const withDur = (i: UnifiedItem, d: number) => ({ ...i, durationSec: d });
  const yt = withDur(song('Midnight City', 'M83', true), 243);
  const sc = withDur(song('Midnight City', 'M83', false, 'sc'), 245);
  const remix = withDur(song('Midnight City (Club Edit)', 'M83', false, 'sc'), 258);
  const long = withDur(song('Midnight City', 'M83', false, 'audius'), 330);
  const merged = mergeDuplicates(rankResults('midnight city', [yt, sc, remix, long]));
  const ids = [merged.topHit, ...merged.items].map((i) => i!.id);
  assert.ok(ids.includes(yt.id) && !ids.includes(sc.id), 'gleicher Song bei 2 Quellen → einmal');
  assert.ok(ids.includes(remix.id) && ids.includes(long.id), 'andere Fassung/Dauer bleibt');
  console.log('✓ Doppelte über Quellen zusammengefasst');
}
