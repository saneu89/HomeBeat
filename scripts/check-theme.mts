// Selbsttest für Farbschema und Darstellung (Plan v9.0, F2 und Paket D): `node scripts/check-theme.mts`
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

import './ts-hooks.mjs';
import { registerHooks } from 'node:module';

registerHooks({
  resolve: (spec, ctx, next) => (spec === 'react-native' ? { url: 'data:text/javascript,export const Platform = {};', shortCircuit: true } : next(spec, ctx)),
});
const { ACCENT_ROWS, contrastIssues, coverTint, createTheme, PALETTES, SURFACE_SWATCHES, typeset } = await import('../src/theme/theme.ts');
const { DEFAULT_DESIGN, isNight, parseDesign } = await import('../src/theme/design.ts');
const { blurhashColor, contrast, fromHsv, minContrast, parseHex, toHsv, withLightness } = await import('../src/theme/color.ts');
type Design = typeof DEFAULT_DESIGN;

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);
const theme = (patch: Partial<Design> = {}, dark = true) => createTheme({ ...DEFAULT_DESIGN, ...patch }, { dark });
const accents = ACCENT_ROWS.flatMap((r) => r.colors);

// Farbrechnung
for (const c of [...accents, ...SURFACE_SWATCHES]) {
  assert.equal(fromHsv(...toHsv(c)), c);
}
assert.deepEqual([parseHex(' E11D48'), parseHex('#fff'), parseHex('#12345'), parseHex('rot')], ['#e11d48', '#ffffff', null, null]);
assert.equal(withLightness('#808080', 0), '#000000');
assert.equal(withLightness('#e11d48', 1), '#ffffff');
assert.equal(Math.round(contrast('#ffffff', '#000000')), 21);
assert.equal(blurhashColor('00TI:j'), blurhashColor('00TI:jABC')); // nur die mittlere Farbe zählt
assert.equal(blurhashColor(''), null);
ok('Farbrechnung: Farbrad und Hex-Eingabe verlustfrei');

// Alle fertigen Kombinationen sind lesbar, jeder Farbwert ist gültig
assert.ok(accents.length >= 24 && new Set(accents).size === accents.length);
let combinations = 0;
for (const palette of Object.keys(PALETTES) as Design['palette'][]) {
  for (const dark of [true, false]) {
    for (const amoled of [true, false]) {
      for (const accent of accents) {
        const t = theme({ palette, accent, amoled }, dark);
        const { colors: c } = t;
        const where = `${palette} ${dark ? 'dunkel' : 'hell'} ${accent}`;
        for (const v of Object.values(c)) assert.match(v, /^(#[0-9a-f]{6}|rgba\(\d+, \d+, \d+, [\d.]+\)|transparent)$/, where);
        for (const k of ['text', 'textMuted', 'accentText', 'accentTextSoft', 'danger', 'warning', 'success'] as const) {
          assert.ok(minContrast(c[k], [c.background, c.card]) >= 4.5, `${where}: ${k}`);
        }
        assert.ok(contrast(c.onAccent, c.accent) >= 3, `${where}: Schrift auf Akzent`);
        assert.equal(t.dark, dark);
        assert.equal(c.accent, accent);
        assert.equal(t.shadows.accentGlow.shadowColor, accent);
        assert.ok(contrastIssues(t).every((i) => i.fix.accent), where);
        combinations++;
      }
    }
  }
}
ok(`Lesbar: ${combinations} Kombinationen aus Thema, Hell/Dunkel, Schwarz und Akzentfarbe`);

// Akzentfarbe erreicht alle abhängigen Werte
const red = theme();
for (const k of ['accent', 'accentPressed', 'accentSoft', 'accentBorder', 'accentText', 'accentTextSoft', 'miniPlayer', 'toast', 'toastText'] as const) {
  assert.notEqual(theme({ accent: '#2563eb' }).colors[k], red.colors[k], k);
}
assert.equal(theme({ amoled: true }).colors.background, '#000000');
assert.notEqual(theme({ amoled: true }, false).colors.background, '#000000');
assert.equal(theme({ background: '#ffffff' }).dark, false, 'helle eigene Hintergrundfarbe → dunkle Schrift');
ok('Akzentfarbe, echtes Schwarz und eigene Hintergrundfarbe wirken überall');

// Kontrastprüfung: warnt und der Vorschlag behebt es – für jede Mischung eigener Farben
let warned = 0;
for (const background of SURFACE_SWATCHES) {
  for (const card of [null, ...SURFACE_SWATCHES]) {
    for (const text of [null, ...SURFACE_SWATCHES]) {
      let design: Design = { ...DEFAULT_DESIGN, background, card, text };
      for (let round = 0; contrastIssues(createTheme(design, { dark: true })).length > 0; round++) {
        assert.ok(round < 4, `nicht behebbar: ${background} ${card} ${text}`);
        design = { ...design, ...contrastIssues(createTheme(design, { dark: true }))[0].fix };
        warned++;
      }
      const { colors: c } = createTheme(design, { dark: true });
      assert.ok(minContrast(c.text, [c.background, c.card]) >= 4.5 && minContrast(c.textMuted, [c.background, c.card]) >= 4.5);
    }
  }
}
assert.ok(warned > 100);
assert.equal(contrastIssues(theme({ text: '#1f2430' }))[0].fixLabel, 'Lesbare Farbe übernehmen');
assert.equal(contrastIssues(theme({ accent: '#0c0d12' })).length, 1);
ok('Kontrastprüfung meldet Unlesbares, jeder Vorschlag führt zu einem lesbaren Design');

for (const cover of ['#ffffff', '#000000', '#facc15', '#e11d48']) {
  for (const dark of [true, false]) {
    const t = theme({}, dark);
    assert.ok(contrast(coverTint(t, cover), t.colors.textMuted) >= 4.5);
  }
}
ok('Farbe aus dem Cover bleibt hinter der Schrift lesbar');

// Schrift
const styles = { title: { fontSize: 14, fontWeight: '800' as const, lineHeight: 20 }, emoji: { fontSize: 17 }, box: { width: 5 } };
assert.equal(typeset(styles, theme()), styles);
const big = typeset(styles, theme({ font: 'rund', fontSize: 'sehrgross' })) as Record<string, Record<string, unknown>>;
assert.deepEqual(big, { title: { fontSize: 14 * 1.3, lineHeight: 26, fontFamily: 'rund-700', fontWeight: 'normal' }, emoji: { fontSize: 17 }, box: { width: 5 } });
assert.deepEqual(['eckig', 'abgerundet', 'rund'].map((corners) => theme({ corners } as Partial<Design>).corner(9)), [0, 9, 999]);
ok('Schriftart, Schriftgröße und Cover-Ecken');

// Gespeichertes und Zeitplan
assert.deepEqual(parseDesign(null), DEFAULT_DESIGN);
assert.deepEqual(parseDesign('kaputt{'), DEFAULT_DESIGN);
assert.deepEqual(parseDesign('null'), DEFAULT_DESIGN);
assert.equal(parseDesign(null, 'blau').accent, '#2563eb', 'Akzentfarbe aus der Zeit vor Paket D');
assert.equal(parseDesign('{}', 'blau').accent, DEFAULT_DESIGN.accent);
assert.equal(parseDesign(null, 'toString').accent, DEFAULT_DESIGN.accent);
const image = { file: 'bild-1.jpg', blur: 20, dim: 60, where: 'all', x: 50, y: 50 };
assert.deepEqual(parseDesign(JSON.stringify({ image, mode: 'light' })), { ...DEFAULT_DESIGN, image, mode: 'light' });
for (const bad of [{ image: { ...image, file: '../../etc/x.jpg' } }, { image: { ...image, dim: 100 } }, { palette: 'toString' }, { accent: 'red' }, { darkFrom: 99 }, { compact: 'ja' }]) {
  assert.deepEqual(parseDesign(JSON.stringify(bad)), DEFAULT_DESIGN, JSON.stringify(bad));
}
assert.deepEqual([19, 20, 23, 0, 6, 7, 12].map((h) => isNight(h, 20, 7)), [false, true, true, true, true, false, false]);
assert.deepEqual([0, 1, 4, 5].map((h) => isNight(h, 1, 5)), [false, true, true, false]);
ok('Gespeichertes Design geprüft gelesen, dunkel nach Uhrzeit über Mitternacht');

// Keine Farbwerte außerhalb von theme.ts
const literal = /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|rgba?\(\d|hsla?\(|[cC]olor(?:=|: )["'](?!transparent)[a-z]+["']/i;
const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/theme[\\/](theme|color)\.ts$/.test(f) && !/discover\.ts$/.test(f));
assert.ok(files.length > 100);
for (const f of files) {
  readFileSync(`src/${f}`, 'utf8').split('\n').forEach((line, i) => assert.ok(!literal.test(line), `Feste Farbe in src/${f}:${i + 1}: ${line.trim()}`));
}
ok('keine festen Farben außerhalb von theme.ts');
