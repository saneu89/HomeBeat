// Selbsttest für die Suchvorschläge (Master-Prompt v8.8): `node scripts/check-suggestions.mts`
// Testdaten: echte Vorschläge von YouTube Music und Deezer (Abruf 05.12.2026, gekürzt).
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

import type { SourceId, UnifiedItem } from '../src/types/UnifiedItem.ts';

registerHooks({
  resolve(spec, ctx, next) {
    try {
      return next(spec, ctx);
    } catch (e) {
      if (spec.startsWith('.') && !spec.endsWith('.ts')) return next(`${spec}.ts`, ctx);
      throw e;
    }
  },
});
const { buildSuggestions, prefixMatch, highlight } = await import('../src/services/suggestions.ts');

let n = 0;
const it = (type: UnifiedItem['type'], title: string, artist = '', source: SourceId = 'yt'): UnifiedItem => ({
  id: `${source}:${n++}`, type, title, artist, source, isLive: false, isExplicit: false,
});
const labels = (s: ReturnType<typeof buildSuggestions>) => s.map((x) => (x.kind === 'text' ? `text:${x.text}` : `${x.item.type}:${x.item.title}`));

// Wortanfänge, Groß-/Kleinschreibung, Akzente
assert.ok(prefixMatch('System of a Down', 'sys'));
assert.ok(prefixMatch('System of a Down', 'down'));
assert.ok(prefixMatch('Ed Sheeran', 'ed sh'));
assert.ok(prefixMatch('Beyoncé', 'beyonce'));
assert.ok(prefixMatch('Édith Piaf', 'edi'));
assert.equal(prefixMatch('System of a Down', 'ystem'), null, 'nur Wortanfänge');
assert.equal(prefixMatch('Ed Sheeran', 'ed ed'), null, 'jedes Wort nur einmal');
assert.deepEqual(highlight('System of a Down', 'down'), [{ text: 'System of a ', hit: false }, { text: 'Down', hit: true }]);
assert.deepEqual(highlight('Ed Sheeran', 'ed sh').filter((p) => p.hit).map((p) => p.text), ['Ed', 'Sh']);

// „sys“: Künstler oben, dann seine Songs, Alben, Text-Vorschläge; „Magic System“ passt auch (Wortanfang)
{
  const s = buildSuggestions('sys', {
    items: [
      it('artist', 'System Of A Down'),
      it('track', 'Toxicity', 'System Of A Down'),
      it('track', 'Chop Suey!', 'System Of A Down'),
      it('artist', 'System of a Down', '', 'deezer'),
      it('artist', 'MAGIC SYSTEM', '', 'deezer'),
      it('artist', 'Wys', '', 'deezer'),
      it('track', 'Chop Suey!', 'System of a Down', 'deezer'),
      it('track', 'Lonely Day', 'System of a Down', 'deezer'),
      it('album', 'Toxicity', 'System of a Down', 'deezer'),
      it('album', 'Mezmerize', 'System of a Down', 'deezer'),
      it('album', 'Hypnotize', 'System of a Down', 'deezer'),
    ],
    texts: ['system of a down', 'system of a down toxicity', 'system of a down chop suey'],
  });
  const l = labels(s);
  assert.deepEqual(l.slice(0, 2), ['artist:System Of A Down', 'artist:MAGIC SYSTEM'], l.join(', '));
  assert.ok(!l.includes('artist:Wys'), 'passt nicht auf Wortanfang');
  assert.deepEqual(l.filter((x) => x.startsWith('track:')), ['track:Toxicity', 'track:Chop Suey!', 'track:Lonely Day'], 'Doppelte zusammengefasst');
  assert.deepEqual(l.filter((x) => x.startsWith('album:')), ['album:Toxicity', 'album:Mezmerize'], 'höchstens 2 Alben');
  assert.ok(!l.includes('text:system of a down'), 'Text gleich Künstlername entfällt');
  assert.ok(l.includes('text:system of a down toxicity'));
  assert.ok(l.length <= 10);
}

// „ed sh“
{
  const l = labels(buildSuggestions('ed sh', {
    items: [it('artist', 'Ed Sheeran'), it('track', 'Perfect', 'Ed Sheeran'), it('artist', 'Ed Sheeran - Piano Covers', '', 'deezer'), it('artist', 'Ed Sheeran', '', 'deezer')],
    texts: ['ed sheeran', 'ed sheeran perfect'],
  }));
  assert.equal(l[0], 'artist:Ed Sheeran');
  assert.equal(l.filter((x) => x === 'artist:Ed Sheeran').length, 1);
  assert.ok(l.includes('track:Perfect'));
}

// „down“: System of a Down aus der eigenen Bibliothek (die Online-Quellen liefern ihn dafür nicht);
// „DOWN“ (ganzer Name) zuerst, „Down Under“ (Name beginnt so) vor Wortanfang mitten im Namen.
{
  const l = labels(buildSuggestions('down', {
    items: [
      it('artist', 'System of a Down', '', 'local'),
      it('track', 'Aerials', 'System of a Down', 'local'),
      it('track', 'Down Under', 'Men At Work'),
      it('artist', 'DOWN', '', 'deezer'),
      it('artist', 'Lil Wayne', '', 'deezer'),
    ],
    texts: ['down under', 'down'],
  }));
  assert.deepEqual(l.filter((x) => x.startsWith('artist:')), ['artist:DOWN', 'artist:System of a Down'], l.join(', '));
  assert.deepEqual(l.filter((x) => x.startsWith('track:')), ['track:Down Under', 'track:Aerials']);
  assert.ok(!l.includes('text:down'), 'Text gleich Eingabe entfällt');
}
console.log('✓ Suchvorschläge: sys, ed sh, down, Hervorhebung');
