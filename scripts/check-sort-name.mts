// Selbsttest für die Sortierung 0–Z / Z–0: `node scripts/check-sort-name.mts`
import assert from 'node:assert/strict';

import './ts-hooks.mjs';

const { sortByName, sortKey } = await import('../src/utils/sortName.ts');
const { sortFavorites } = await import('../src/utils/lists.ts');

const sort = (names: string[], order: 'name' | 'nameDesc' = 'name') => sortByName(names, order, (n) => n);

// Zahlen zuerst und natürlich, dann A bis Z; Sonderzeichen und Leerzeichen am Anfang zählen nicht.
const sorted = ['#1 Hits', '2 Live Crew', '10cc', '  ABBA', 'Ärzte', 'azur', '(Radio) Bob', 'Radio 1', 'Radio 2', 'Radio 10', 'Über uns', 'ZDF'];
for (const mixed of [[...sorted].reverse(), [...sorted].sort(), [...sorted].sort(() => Math.random() - 0.5)]) {
  assert.deepEqual(sort(mixed), ['#1 Hits', '2 Live Crew', '10cc', '  ABBA', 'Ärzte', 'azur', 'Radio 1', 'Radio 2', 'Radio 10', '(Radio) Bob', 'Über uns', 'ZDF']);
  assert.deepEqual(sort(mixed, 'nameDesc'), sort(mixed).reverse(), 'Z–0 ist genau die Umkehrung');
}
// Groß-/Kleinschreibung, Umlaute, ß, Akzente, Zierschrift.
for (const [a, b] of [['ÄRZTE', 'arzte'], ['Öl', 'ol'], ['Über', 'uber'], ['Straße', 'STRASSE'], ['Beyoncé', 'beyonce'], ['Ørsted', 'orsted'], ['𝗥𝗮𝗱𝗶𝗼', 'radio'], ['007', '7'], ['AC/DC', 'ac dc']]) {
  assert.equal(sortKey(a), sortKey(b), `${a} = ${b}`);
}
// Gleicher Schlüssel: feste Reihenfolge, egal wie die Liste ankommt. Nur Sonderzeichen: hinter Z.
assert.deepEqual(sort(['bob', 'Bob', '***', 'Zoo']), sort(['Zoo', '***', 'Bob', 'bob']));
assert.equal(sort(['***', 'Zoo', '1']).at(-1), '***');
// Kürzerer Titel vor längerem, der Künstler entscheidet erst bei gleichem Titel.
const songs = [['Abba Gold', 'A'], ['Abba', 'Z'], ['Abba', 'B']].map(([title, artist]) => ({ title, artist })) as Parameters<typeof sortFavorites>[0];
assert.deepEqual(sortFavorites(songs, 'title').map((s) => `${s.title}/${s.artist}`), ['Abba/B', 'Abba/Z', 'Abba Gold/A']);
assert.deepEqual(sortFavorites(songs, 'artistDesc').map((s) => s.artist), ['Z', 'B', 'A']);
// Die Eingabe bleibt unverändert.
const input = ['b', 'a'];
sort(input);
assert.deepEqual(input, ['b', 'a']);

console.log('sort-name: ok');
