// Selbsttest für die Prüfung der Fern-Konfiguration: `node scripts/check-remote-config.mts`
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

const src = new URL('../src/', import.meta.url);
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('@/')) spec = new URL(spec.slice(2), src).href;
    try {
      return next(spec, ctx);
    } catch (e) {
      if (!spec.endsWith('.ts') && (spec.startsWith('.') || spec.startsWith('file:'))) return next(`${spec}.ts`, ctx);
      throw e;
    }
  },
});
const { parseRemoteConfig, compareVersions, isAttemptDisabled } = await import(pathToFileURL('src/config/remote.ts').href);

// Beispieldatei ist gültig
const example = parseRemoteConfig(JSON.parse(readFileSync('remote-config.example.json', 'utf8')));
assert.equal(example.app?.latestVersion, '0.2.0');
assert.deepEqual(example.youtubeClientOrder?.slice(0, 2), ['YTMUSIC', 'ANDROID_VR']);
assert.equal(example.shazam?.enabled, true, 'Songerkennung im Beispiel an');

// Falsche Schema-Version → verworfen
assert.throws(() => parseRemoteConfig({ schemaVersion: 2 }));
assert.throws(() => parseRemoteConfig([]));

// Ungültige Einzelwerte werden ignoriert
const c = parseRemoteConfig({
  schemaVersion: 1,
  unbekannt: true,
  disabledAttempts: ['yt-direct:IOS', 'invidious', 'DROP TABLE;', 5],
  disabledSources: ['sc', 'gibtsnicht'],
  instances: { invidious: { add: ['https://inv.example.org/', 'http://unsicher.org', 'https://x.org/pfad'], block: [] } },
  timeoutsMs: { streamAttempt: 50, search: { yt: 5000, foo: 3000 } },
  app: { latestVersion: '0.3.0', downloadUrl: 'javascript:alert(1)' },
});
assert.deepEqual(c.disabledAttempts, ['yt-direct:IOS', 'invidious']);
assert.deepEqual(c.disabledSources, ['sc']);
assert.deepEqual(c.instances?.invidious?.add, ['https://inv.example.org']);
assert.equal(c.timeoutsMs?.streamAttempt, undefined);
assert.deepEqual(c.timeoutsMs?.search, { yt: 5000 });
assert.equal(c.app, undefined);

assert.ok(isAttemptDisabled(c, 'yt-direct:IOS'));
assert.ok(isAttemptDisabled(c, 'invidious:0'));
assert.ok(!isAttemptDisabled(c, 'yt-direct:IOSX'));
assert.ok(!isAttemptDisabled(c, 'yt-direct:YTMUSIC'));

// Mitteilung ohne Update: nur mit id und Text
assert.deepEqual(parseRemoteConfig({ schemaVersion: 1, news: { id: 'n1', text: ' YouTube hakt. ' } }).news, { id: 'n1', text: 'YouTube hakt.' });
assert.equal(parseRemoteConfig({ schemaVersion: 1, news: { text: 'ohne id' } }).news, undefined);
assert.equal(example.news, undefined);

assert.ok(compareVersions('0.10.0', '0.9.1') > 0);
assert.equal(compareVersions('1.0', '1.0.0'), 0);
assert.ok(compareVersions('0.2.0', '0.3.0') < 0);
console.log('✓ Fern-Konfiguration: Prüfung, Abschalten, Versionsvergleich');
