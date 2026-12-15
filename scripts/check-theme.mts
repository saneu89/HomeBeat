// Selbsttest für das Farbschema (Plan v9.0, F2): `node scripts/check-theme.mts`
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

import './ts-hooks.mjs';
import { registerHooks } from 'node:module';

registerHooks({
  resolve: (spec, ctx, next) =>
    spec === 'react-native' ? { url: 'data:text/javascript,export const Platform = { select: (o) => o.android };', shortCircuit: true } : next(spec, ctx),
});
const { ACCENTS, createTheme } = await import('../src/theme/theme.ts');

// Jede Akzentfarbe erreicht alle abhängigen Werte – nichts bleibt rötlich, auch nicht Schatten, Mini-Player und Meldungen.
const red = createTheme('rot');
const dependent = ['headerTint', 'accent', 'accentPressed', 'accentSoft', 'accentBorder', 'accentGlow', 'accentText', 'accentTextSoft', 'playerGlow', 'miniPlayer', 'toast', 'toastText'] as const;
for (const { id, color } of ACCENTS) {
  const t = createTheme(id);
  assert.equal(t.colors.accent, color);
  assert.deepEqual([t.shadows.accentGlow.shadowColor, t.shadows.logo.shadowColor], [color, color]);
  for (const v of Object.values(t.colors)) assert.match(v, /^(#[0-9a-f]{6}|rgba\(\d+, \d+, \d+, [\d.]+\)|transparent)$/);
  if (id !== 'rot') for (const k of dependent) assert.notEqual(t.colors[k], red.colors[k], `${id}: ${k}`);
}
assert.equal(createTheme(null).accentId, 'rot');
assert.equal(createTheme('toString').accentId, 'rot', 'unbekannte Auswahl → Rot');

// Keine Farbwerte außerhalb von theme.ts
const literal = /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|rgba?\(|hsla?\(|[cC]olor(?:=|: )["'](?!transparent)[a-z]+["']/i;
const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/theme[\\/]theme\.ts$/.test(f) && !/discover\.ts$/.test(f));
assert.ok(files.length > 100);
for (const f of files) {
  readFileSync(`src/${f}`, 'utf8').split('\n').forEach((line, i) => assert.ok(!literal.test(line), `Feste Farbe in src/${f}:${i + 1}: ${line.trim()}`));
}
console.log('✓ Farbschema: alle Akzentfarben vollständig, keine festen Farben außerhalb von theme.ts');
