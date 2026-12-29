// Selbsttest für Fehlerberichte über Expo Observe und das gespeicherte Fehlerprotokoll (v9.3, Block 7): `node scripts/check-observe.mts`
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';

let handled: unknown[] = [];
let handler: (error: unknown, isFatal?: boolean) => void = (e) => void handled.push(e);
Object.assign(globalThis, { ErrorUtils: { getGlobalHandler: () => handler, setGlobalHandler: (h: typeof handler) => void (handler = h) } });

const { observe } = (await import('expo-observe')) as unknown as {
  observe: { reports: { name: string; message: string; stack?: string; attributes: Record<string, unknown> }[]; events: { name: string; attributes: Record<string, unknown> }[]; consent: string | null; config: unknown; dispatched: number };
};
const obs = await import('../src/services/observe.ts');
const log = await import('../src/services/errorLog.ts');
const { privateSession } = await import('../src/services/privacy.ts');
const { getDb } = await import('../src/database/db.ts');
const { getSetting } = await import('../src/database/settingsRepo.ts');

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);
const URL_WITH_TOKEN = 'https://rr1---sn-x.googlevideo.com/videoplayback?id=1&pot=GEHEIMTOKEN123&n=x';
await getDb();

// ── 1 Einrichten: nur Fehler, keine Metriken, eigener bereinigter Handler ──
{
  obs.setupObserve();
  assert.deepEqual(observe.config, { sampleRate: 0, errorSampleRate: 1, errorHandlingEnabled: false, networkTraces: false, ignoredMetrics: ['expo.app_startup.tti'] });
  const boom = new TypeError(`Abruf ${URL_WITH_TOKEN} fehlgeschlagen`);
  boom.stack = `TypeError: ${boom.message}\n    at x (${URL_WITH_TOKEN})`;
  handler(boom, true);
  const [r] = observe.reports;
  assert.equal(r.name, 'TypeError');
  assert.ok(!JSON.stringify(r).includes('GEHEIMTOKEN'), 'kein Token in Text und Stack');
  assert.equal(r.attributes['homebeat.fatal'], true);
  assert.deepEqual(handled, [boom], 'der bisherige Handler bekommt den Fehler weiter (Absturz wie vorher)');
  privateSession.set(true);
  handler(new Error('privat'), false);
  privateSession.set(false);
  assert.equal(observe.reports.length, 1, 'private Sitzung meldet nichts');
  ok('Einrichten, bereinigter Absturz, private Sitzung');
}

// ── 2 Abspielfehler: nur Weg und Status, kein Songtitel, je Ursache einmal pro Stunde ──
{
  observe.reports.length = 0;
  const details = ['yt-direct:YTMUSIC: HTTP 403 nach 1,1 MB', `yt-direct:ANDROID_VR: LOGIN_REQUIRED (${URL_WITH_TOKEN})`, 'jiosaavn: keine Treffer – Treffer: „Geheimer Song“ – Band'];
  assert.deepEqual(obs.playbackCause('yt', details), { key: 'yt|yt-direct:YTMUSIC 403,yt-direct:ANDROID_VR LOGIN_REQUIRED,jiosaavn Fehler', ways: 'yt-direct:YTMUSIC 403, yt-direct:ANDROID_VR LOGIN_REQUIRED, jiosaavn Fehler' });
  const t = 1_000_000;
  assert.equal(await obs.reportPlaybackFailure('yt', '„Geheimer Song“ konnte über keine Quelle geladen werden.', details, t), true);
  assert.equal(await obs.reportPlaybackFailure('yt', 'egal', details, t + 59 * 60_000), false, 'dieselbe Ursache nicht vor Ablauf einer Stunde');
  assert.equal(await obs.reportPlaybackFailure('yt', 'egal', details.slice(0, 1), t + 60_000), true, 'andere Ursache sofort');
  assert.equal(await obs.reportPlaybackFailure('yt', 'egal', details, t + 61 * 60_000), true, 'nach einer Stunde wieder');
  assert.match((await getSetting('observeSent')) ?? '', /yt\|/, 'Sperre übersteht einen Neustart');
  const text = JSON.stringify(observe.reports);
  assert.ok(!text.includes('Geheimer Song') && !text.includes('GEHEIMTOKEN'), 'weder Titel noch Token');
  assert.equal(observe.reports[0].attributes['homebeat.quelle'], 'yt');
  ok('Abspielfehler: Ursache, ohne Titel, höchstens einmal pro Stunde');
}

// ── 3 Zustimmung und „Bericht direkt senden“ ──
{
  observe.reports.length = 0;
  assert.equal(await obs.getConsent(), null, 'noch nie gefragt');
  await obs.setConsent('granted');
  assert.deepEqual([observe.consent, await obs.getConsent(), obs.needsRestart()], ['granted', 'granted', false]);
  const preview = obs.reportPreview({ message: `  Bricht ab ${URL_WITH_TOKEN} ${'x'.repeat(3000)}`, name: 'Oma', report: 'Version 0.7.1' });
  assert.equal(preview.message.length, obs.MAX_MESSAGE);
  assert.ok(!preview.message.includes('GEHEIMTOKEN'));
  assert.equal(await obs.sendReport({ message: 'Hallo', name: 'Oma' }, false), 'queued', 'ohne Internet: „wird gesendet, sobald Internet da ist“');
  assert.equal(await obs.sendReport({ message: 'Hallo' }, true), 'handed');
  assert.equal(observe.dispatched, 1);
  assert.deepEqual(observe.reports.map((r) => [r.name, r.attributes['homebeat.nachricht'], r.attributes['homebeat.name']]), [['Bericht', 'Hallo', 'Oma'], ['Bericht', 'Hallo', undefined]]);
  privateSession.set(true);
  assert.equal(await obs.sendReport({ message: 'Hallo' }, true), 'private');
  privateSession.set(false);
  await obs.setConsent('not-granted');
  assert.equal(obs.needsRestart(), true, 'nach dem Widerruf erst nach einem Neustart wieder');
  ok('Zustimmung, Vorschau mit Grenzen, Senden mit und ohne Internet');
}

// ── 4 Fehlerprotokoll: übersteht das Schließen, 50 Einträge, 14 Tage, nichts aus der privaten Sitzung ──
{
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const entry = (at: number, extra: object = {}) => ({ at, song: 'S', message: 'm', details: [], ...extra });
  const stored = log.storedLog([entry(now), entry(now, { private: true }), entry(now - 15 * day), ...Array.from({ length: 60 }, (_, i) => entry(now - i))], [entry(now)], now);
  assert.equal(stored.errors.length, 50);
  assert.ok(stored.errors.every((e) => !e.private && now - e.at < 14 * day));
  log.logPlaybackError({ song: 'Neu', message: 'vorher', details: [] });
  await log.loadErrorLog(now);
  await log.saveErrorLog(now);
  const saved = JSON.parse((await getSetting('errorLog')) ?? '{}') as { errors: { song: string }[] };
  assert.equal(saved.errors[0].song, 'Neu');
  ok('Fehlerprotokoll gespeichert (50 Einträge, 14 Tage, ohne private Sitzung)');
}

// ── 5 Zwei Stufen: alte Zustimmung nur Fehler und neu fragen, neue mit Messwerten; private Sitzung setzt aus ──
{
  const tick = () => new Promise((r) => setTimeout(r, 20));
  const { setSetting } = await import('../src/database/settingsRepo.ts');
  const changes: boolean[] = [];
  obs.onConsentChange((full) => changes.push(full));
  await setSetting('observeConsent', 'granted');
  assert.deepEqual([await obs.getConsent(), await obs.needsNewConsent()], ['granted', true], 'alte Zustimmung zählt, wird aber neu erfragt');
  await obs.setConsent('granted');
  assert.equal(await obs.needsNewConsent(), false);
  assert.equal(obs.metricsAllowed(), true);
  assert.equal((observe.config as { sampleRate: number }).sampleRate, 1, 'mit neuer Zustimmung auch Messwerte');
  privateSession.set(true);
  await tick();
  assert.deepEqual([obs.metricsAllowed(), (observe.config as { sampleRate: number }).sampleRate, observe.consent], [false, 0, 'not-granted'], 'private Sitzung: Observe sammelt nichts');
  privateSession.set(false);
  await tick();
  assert.deepEqual([obs.metricsAllowed(), observe.consent], [true, 'granted']);
  await obs.setConsent('not-granted');
  assert.deepEqual([obs.metricsAllowed(), (observe.config as { sampleRate: number }).sampleRate, changes], [false, 0, [true, false]]);
  ok('Zustimmung in zwei Stufen, Messwerte nur mit neuer Zustimmung und nie in der privaten Sitzung');
}

// ── 6 Tageszusammenfassung der Wiedergabe und Warnung „YouTube-Ablehnung“ ──
{
  const stats = await import('../src/services/playbackStats.ts');
  assert.deepEqual(
    [
      `HTTP 403 nach 1,1 MB (Video abc123, itag 140, PO-Token 116 Zeichen)`,
      'YouTube (YTMUSIC): kein PO-Token – PO-Token: Vorbereitung Zeitüberschreitung',
      'YouTube (YTMUSIC): kein PO-Token – WebView antwortet nicht',
      'YouTube (ANDROID_VR): LOGIN_REQUIRED – Sign in',
      'Zeitüberschreitung (erst nach 94 s, App war angehalten)',
      'Network request failed',
      'Zeitüberschreitung',
    ].map(stats.failCode),
    ['403', 'Token-Zeitlimit', 'Token-sonst', 'LOGIN_REQUIRED', 'angehalten', 'kein-Netz', 'Zeitlimit'],
  );
  const token = (why: string) => stats.failCode(`YouTube (YTMUSIC): kein PO-Token – ${why}`);
  assert.deepEqual(
    ['Network request failed', 'PO-Token: WebView nicht bereit (App im Hintergrund?)', 'Aborted', 'PO-Token: Create HTTP 503', 'PO-Token: Create HTTP 403', 'PO-Token: GenerateIT HTTP 429', 'PO-Token: GenerateIT ohne Integritäts-Token', 'BotGuard nicht verfügbar'].map(token),
    ['Token-kein-Netz', 'Token-Hintergrund', 'Token-Zeitlimit', 'Token-503', 'Token-403', 'Token-429', 'Token-abgelehnt', 'Token-BotGuard'],
  );
  const day1 = new Date(2027, 0, 5, 12).getTime();
  const later = (min: number) => day1 + min * 60_000;
  await obs.setConsent('granted');
  await stats.startPlaybackStats(day1);
  observe.reports.length = 0;
  stats.noteSongStart('stream', 'wlan', 1200, later(1));
  stats.noteSongStart('stream', 'mobil', 9000, later(2));
  stats.noteSongStart('stream', 'wlan', 3000, later(3));
  stats.noteSongStart('stream', 'wlan', undefined, later(4)); // vorgeladen: zählt, ohne Ladezeit
  stats.noteSongStart('handy', 'wlan', 100, later(5));
  stats.noteSongStart('cache', 'sonst', 50, later(6));
  stats.noteStall(later(7));
  stats.notePoToken('gut', later(8));
  stats.notePoToken('schlecht', later(8));
  stats.notePoToken('403', later(8));
  const ytm = 'yt-direct:YTMUSIC';
  stats.noteWay(ytm, true, '', 'yt:a', later(9));
  // Zeitlimit, angehaltene App und fehlendes Internet sind keine Ablehnung.
  stats.noteWay(ytm, false, 'Zeitüberschreitung', 'yt:x', later(10));
  stats.noteWay(ytm, false, 'Zeitüberschreitung (erst nach 94 s, App war angehalten)', 'yt:y', later(10));
  stats.noteWay(ytm, false, 'YouTube (YTMUSIC): kein PO-Token – PO-Token: Vorbereitung Zeitüberschreitung', 'yt:z', later(10));
  stats.noteWay(ytm, false, `HTTP 403 (Video geheim1, ${URL_WITH_TOKEN})`, 'yt:1', later(11));
  stats.noteWay(ytm, false, 'YouTube (YTMUSIC): kein PO-Token – WebView antwortet nicht', 'yt:2', later(12));
  stats.noteWay(ytm, false, 'HTTP 403', 'yt:2', later(13));
  assert.equal(observe.reports.length, 0, 'zwei verschiedene Songs reichen nicht');
  stats.noteWay('yt-direct:frisch', false, 'HTTP 403', 'yt:3', later(14));
  stats.noteWay(ytm, false, 'HTTP 403', 'yt:4', later(15));
  assert.deepEqual(observe.reports.map((r) => [r.name, r.attributes['homebeat.songs']]), [['YouTube-Ablehnung', 3]], 'ab drei Songs, einmal am Tag');
  stats.noteWay('jiosaavn', false, 'HTTP 404', 'yt:a', later(16));
  const attrs = stats.dailyAttributes(stats.statsState().current!);
  assert.deepEqual(
    [attrs['homebeat.songs'], attrs['homebeat.songs.handy'], attrs['homebeat.songs.zwischenspeicher'], attrs['homebeat.start.anzahl'], attrs['homebeat.start.mittel_ms'], attrs['homebeat.start.median_ms'], attrs['homebeat.start.laengste_ms'], attrs['homebeat.start.ueber_8s']],
    [6, 1, 1, 5, 2670, 1200, 9000, 1],
  );
  assert.deepEqual([attrs['homebeat.netz.wlan'], attrs['homebeat.netz.mobil'], attrs['homebeat.nachladen'], attrs['homebeat.potoken.gut'], attrs['homebeat.potoken.403']], [4, 1, 1, 1, 1]);
  assert.equal(attrs[`homebeat.weg.${ytm}.ok`], 1);
  assert.equal(attrs[`homebeat.weg.${ytm}.fehler`], '403:3,Zeitlimit:1,angehalten:1,Token-Zeitlimit:1,Token-sonst:1');
  const text = JSON.stringify([attrs, observe.reports]);
  assert.ok(!/geheim1|GEHEIMTOKEN|yt:\d|googlevideo/.test(text), 'keine Video-IDs, Song-IDs, Adressen oder Token');
  // Token-Fehler ohne Ablehnung durch YouTube und Wege aus dem Abgleich (Vorsatz „match:yt:“) am nächsten Tag.
  observe.reports.length = 0;
  const next = (min: number) => day1 + 25 * 60 * 60 * 1000 + min * 60_000; // Ablehnungen vom Vortag sind dann älter als 24 h
  ['Network request failed', 'PO-Token: WebView nicht bereit (App im Hintergrund?)', 'Aborted', 'PO-Token: Create HTTP 503'].forEach((why, i) =>
    stats.noteWay('match:yt:yt-direct:YTMUSIC', false, `YouTube (YTMUSIC): kein PO-Token – ${why}`, `yt:t${i}`, next(i)),
  );
  assert.equal(observe.reports.length, 0, 'vier Songs ohne Token, aber nie von YouTube abgelehnt: keine Warnung');
  stats.noteWay('match:yt:yt-direct:YTMUSIC', false, 'HTTP 403', 'yt:m1', next(10));
  stats.noteWay('match:yt:yt-direct:frisch', false, 'YouTube (YTMUSIC): kein PO-Token – PO-Token: Create HTTP 403', 'yt:m2', next(11));
  stats.noteWay('yt-direct:YTMUSIC', false, 'HTTP 403', 'yt:m3', next(12));
  assert.deepEqual(
    observe.reports.map((r) => [r.name, r.attributes['homebeat.songs'], r.attributes['homebeat.yt-direct:YTMUSIC'], r.attributes['homebeat.yt-direct:frisch']]),
    [['YouTube-Ablehnung', 3, '403:2,Token-kein-Netz:1,Token-Hintergrund:1,Token-Zeitlimit:1,Token-503:1', 'Token-403:1']],
    'Abgleich zählt mit, Codes ohne Vorsatz zusammengefasst',
  );
  // Private Sitzung zählt nichts.
  const before = stats.dailyAttributes(stats.statsState().current!)['homebeat.songs'];
  privateSession.set(true);
  await new Promise((r) => setTimeout(r, 20));
  stats.noteSongStart('stream', 'wlan', 500, next(20));
  privateSession.set(false);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(stats.dailyAttributes(stats.statsState().current!)['homebeat.songs'], before);
  // Nächster Tag, nächster Start: genau eine Zusammenfassung für den 5. Januar.
  observe.events.length = 0;
  await stats.saveStats();
  const day2 = day1 + 24 * 60 * 60 * 1000;
  await stats.startPlaybackStats(day2);
  await stats.startPlaybackStats(day2 + 60_000);
  assert.deepEqual(observe.events.map((e) => [e.name, e.attributes['homebeat.tag'], e.attributes['homebeat.songs']]), [['playback.daily', '2027-01-05', 6]]);
  // Widerruf löscht alle Zähler.
  stats.noteSongStart('stream', 'wlan', 500, day2 + 120_000);
  await obs.setConsent('not-granted');
  assert.deepEqual([stats.statsState().current, stats.statsState().pending, stats.statsState().rejects], [null, [], {}]);
  ok('Tageszusammenfassung: Songs, Ladezeiten, Wege mit Fehlercode, PO-Token; Warnung ab 3 Songs; privat und Widerruf');
}

console.log(`Alle ${n} Tests für Fehlerberichte bestanden.`);
process.exit(0);
