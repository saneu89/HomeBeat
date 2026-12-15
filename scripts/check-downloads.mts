// Selbsttest für den DownloadService: `node scripts/check-downloads.mts`
// Lokaler HTTP-Server mit Range-Unterstützung statt echter Quelle; Dateien und Netz sind ersetzt (native-stubs).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { UnifiedItem } from '../src/types/UnifiedItem.ts';

const { createRateLimiter, extensionFor, fileBaseName, totalFromContentRange } = await import('../src/services/downloadUtils.ts');
const { DownloadService, DEFAULT_DOWNLOAD_SETTINGS } = await import('../src/services/DownloadService.ts');
const { StreamResolver } = await import('../src/services/StreamResolver.ts');
const { getDb } = await import('../src/database/db.ts');
const { files, disk } = (await import('expo-file-system')) as unknown as { files: Map<string, Uint8Array>; disk: { free: number } };
const { setNetwork } = (await import('expo-network')) as unknown as { setNetwork: (s: { type: string }) => void };

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);

// 1. Taktung: drei Blöcke à 1 MB bei 1 MB/s → warten 0, 1 und 2 s (gemeinsame Uhr, keine Spitzen).
{
  let clock = 0;
  const waits: number[] = [];
  const take = createRateLimiter(() => clock, async (ms) => void waits.push(ms));
  await Promise.all([take(1e6, 1e6), take(1e6, 1e6), take(1e6, 1e6)]);
  assert.deepEqual(waits, [1000, 2000]);
  clock = 10_000; // lange Pause: keine angesparte Zeit
  await take(1e6, 1e6);
  await take(1e6, 1e6);
  assert.deepEqual(waits, [1000, 2000, 1000]);
  await take(5e6, 0); // unbegrenzt
  assert.equal(waits.length, 3);
  assert.equal(totalFromContentRange('bytes 0-524287/1300000'), 1300000);
  assert.equal(totalFromContentRange('bytes */*'), null);
  assert.equal(extensionFor('audio/webm; codecs="opus"', 'https://x/y'), 'webm');
  assert.equal(extensionFor(undefined, 'https://x/a.mp3?sig=1'), 'mp3');
  assert.notEqual(fileBaseName('yt:a_b'), fileBaseName('yt:a:b'));
  ok('Tempolimit über alle Downloads, Content-Range, Dateiendung, Dateinamen');
}

// Testserver: /song/<name> liefert `content[name]`, mit Range; `expired` = 403 für alte Adressen.
const content: Record<string, Buffer> = {};
/** Songs, deren erste Adresse abgelaufen ist (403). */
const expireFirst = new Set<string>();
const requests: string[] = [];
const server = createServer((req, res) => {
  const url = req.url ?? '';
  requests.push(`${url} ${req.headers.range ?? ''}`);
  const name = url.split('?')[0].replace('/song/', '');
  if (expireFirst.has(name) && url.endsWith('?v=0')) return void res.writeHead(403).end();
  const body = content[name];
  if (!body) return void res.writeHead(404).end();
  if (url.startsWith('/art')) return void res.writeHead(200).end(body);
  const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? '');
  if (!m) return void res.writeHead(200, { 'content-length': body.length }).end(body);
  const start = Number(m[1]);
  const end = Math.min(Number(m[2]), body.length - 1);
  if (start >= body.length) return void res.writeHead(416).end();
  res.writeHead(206, { 'content-range': `bytes ${start}-${end}/${body.length}` }).end(body.subarray(start, end + 1));
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

// Der StreamResolver liefert die Testadresse; jeder Abruf eine neue (wie bei YouTube).
const urlVersion: Record<string, number> = {};
let resolves = 0;
StreamResolver.resolve = async (item: UnifiedItem) => {
  resolves++;
  const name = item.id.replace('yt:', '');
  urlVersion[name] = (urlVersion[name] ?? -1) + 1;
  const url = `${base}/song/${name}?v=${urlVersion[name]}`;
  return {
    stream: { url, source: 'yt', via: 'Test', isLocal: false, mimeType: 'audio/mp4', bitrateKbps: 128, codec: 'mp4a', expiresAt: Date.now() + 60_000 },
    attemptKey: 'test',
    playedItem: item,
    failures: [],
  };
};

const song = (name: string): UnifiedItem => ({ id: `yt:${name}`, type: 'track', source: 'yt', title: name, artist: 'Test', isLive: false, isExplicit: false });
const info = (name: string) => DownloadService.infoFor(`yt:${name}`);
async function until(what: string, cond: () => boolean, ms = 8000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`Zeitüberschreitung: ${what} (${DownloadService.block() ?? 'nicht blockiert'})`);
    await new Promise((r) => setTimeout(r, 20));
  }
}
const fileOf = (name: string) => [...files.entries()].find(([k]) => k.includes(fileBaseName(`yt:${name}`)) && !k.endsWith('.jpg'));
const MB = 1024 * 1024;

await DownloadService.init();
await DownloadService.setSettings({ ...DEFAULT_DOWNLOAD_SETTINGS, wifiOnly: true });

// 2. Download in Blöcken, Datei = Original, Cover mitgeladen.
{
  content.a = randomBytes(1.3 * MB);
  content['/art/a'] = Buffer.from('JPEG');
  await DownloadService.add([{ ...song('a'), artworkUrl: `${base}/art/a` }]);
  await until('a fertig', () => info('a')?.status === 'done');
  assert.ok(Buffer.from(fileOf('a')![1]).equals(content.a));
  assert.equal(requests.filter((r) => r.startsWith('/song/a')).length, 3); // 1,3 MB in Blöcken zu 512 KB
  assert.ok(DownloadService.artworkFor('yt:a')?.endsWith('.jpg'));
  const row = await (await getDb()).getFirstAsync<{ status: string; bytes_done: number }>("SELECT * FROM downloads WHERE track_id = 'yt:a'");
  assert.deepEqual([row?.status, row?.bytes_done], ['done', content.a.length]);
  ok('Download in Range-Blöcken, Datei unverändert, Cover gespeichert, Tabelle aktuell');
}

// 3. Mobilfunk mit „Nur über WLAN“: pausiert mitten im Download, im WLAN weiter an derselben Stelle.
{
  content.b = randomBytes(3 * MB);
  await DownloadService.setSettings({ ...DownloadService.settings(), speedMBs: 1 });
  await DownloadService.add([song('b')]);
  await until('b angefangen', () => (info('b')?.done ?? 0) > 0);
  setNetwork({ type: 'CELLULAR' });
  await until('b pausiert', () => info('b')?.status === 'queued');
  const partial = fileOf('b')![1].length;
  assert.ok(partial > 0 && partial < content.b.length);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(info('b')?.status, 'queued');
  const before = requests.length;
  await DownloadService.setSettings({ ...DownloadService.settings(), speedMBs: 0 });
  setNetwork({ type: 'WIFI' });
  await until('b fertig', () => info('b')?.status === 'done');
  assert.ok(Buffer.from(fileOf('b')![1]).equals(content.b));
  assert.ok(requests.slice(before).every((r) => !r.endsWith('bytes=0-524287')), 'fortgesetzt, nicht von vorn');
  ok('WLAN-Regel: pausiert bei Mobilfunk, setzt im WLAN an derselben Stelle fort');
}

// 4. Abgelaufene Adresse → neu holen und weiter; andere Dateigröße beim Fortsetzen → von vorn.
{
  content.c = randomBytes(1.2 * MB);
  expireFirst.add('c');
  const r0 = resolves;
  await DownloadService.add([song('c')]);
  await until('c fertig', () => info('c')?.status === 'done' || info('c')?.status === 'error');
  assert.equal(info('c')?.status, 'done', info('c')?.error);
  assert.ok(resolves - r0 >= 2);
  assert.ok(Buffer.from(fileOf('c')![1]).equals(content.c));

  content.d = randomBytes(2 * MB);
  await DownloadService.setSettings({ ...DownloadService.settings(), speedMBs: 1 });
  await DownloadService.add([song('d')]);
  await until('d angefangen', () => (info('d')?.done ?? 0) > 0);
  setNetwork({ type: 'CELLULAR' });
  await until('d pausiert', () => info('d')?.status === 'queued');
  content.d = randomBytes(1.5 * MB); // inzwischen anderes Format
  await DownloadService.setSettings({ ...DownloadService.settings(), speedMBs: 0 });
  setNetwork({ type: 'WIFI' });
  await until('d fertig', () => info('d')?.status === 'done');
  assert.ok(Buffer.from(fileOf('d')![1]).equals(content.d));
  ok('Abgelaufene Adresse wird erneuert; anderes Format beim Fortsetzen → Neustart statt kaputter Datei');
}

// 5. Fehler bleibt stehen (kein stilles Weiterspringen), „Erneut versuchen“ klappt danach.
{
  await DownloadService.add([song('fehlt')]);
  await until('fehlt: Fehler', () => info('fehlt')?.status === 'error');
  assert.match(info('fehlt')!.error!, /HTTP 404/);
  content.fehlt = randomBytes(1000);
  await DownloadService.retry(['yt:fehlt']);
  await until('fehlt fertig', () => info('fehlt')?.status === 'done');
  ok('Fehlgeschlagener Download zeigt den Grund, „Erneut versuchen“ lädt ihn');
}

// 6. Speicher-Obergrenze: neuer Download wartet, nach dem Löschen geht es weiter.
{
  const used = DownloadService.usedBytes();
  await DownloadService.setSettings({ ...DownloadService.settings(), limitGB: (used + 100_000) / 1024 ** 3 } as never);
  content.e = randomBytes(MB);
  await DownloadService.add([song('e')]);
  await until('Grenze erkannt', () => DownloadService.block() === 'limit');
  assert.equal(info('e')?.status, 'queued');
  await DownloadService.remove(['yt:b']);
  assert.equal(fileOf('b'), undefined);
  await until('e fertig', () => info('e')?.status === 'done');
  disk.free = 50 * MB;
  content.f = randomBytes(1000);
  await DownloadService.add([song('f')]);
  await until('Speicher knapp', () => DownloadService.block() === 'disk');
  disk.free = 10 * 1024 ** 3;
  await DownloadService.setSettings({ ...DownloadService.settings(), limitGB: 0 });
  await until('f fertig', () => info('f')?.status === 'done');
  ok('Speicher-Obergrenze und knapper Speicher pausieren mit Grund; Löschen gibt Platz frei');
}

// 7. SD-Karte: neue Downloads landen dort; ohne Karte wartet der Download.
{
  const { system } = (await import('expo')) as unknown as { system: { card: { uri: string; free: number } | null } };
  system.card = { uri: 'file:///storage/karte/files', free: 10 * 1024 ** 3 };
  await DownloadService.setSettings({ ...DownloadService.settings(), storage: 'sd' });
  content.g = randomBytes(MB);
  await DownloadService.add([song('g')]);
  await until('g fertig', () => info('g')?.status === 'done');
  assert.match(fileOf('g')![0], /^file:\/\/\/storage\/karte\/files\/downloads\//);
  system.card = null;
  content.h = randomBytes(1000);
  await DownloadService.add([song('h')]);
  await until('Karte fehlt', () => DownloadService.block() === 'sd');
  assert.equal(info('h')?.status, 'queued');
  await DownloadService.setSettings({ ...DownloadService.settings(), storage: 'phone' });
  await until('h fertig', () => info('h')?.status === 'done');
  system.card = { uri: 'file:///storage/karte/files', free: 10 * 1024 ** 3 };
  ok('SD-Karte als Speicherort; fehlt sie, warten neue Downloads mit Grund');
}

// 8. Alle löschen: Dateien und Tabelle leer.
{
  await DownloadService.removeAll();
  assert.equal([...files.keys()].filter((k) => k.includes('/downloads/')).length, 0);
  const row = await (await getDb()).getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM downloads');
  assert.equal(row?.n, 0);
  ok('„Alle Downloads löschen“ entfernt Dateien und Einträge');
}

server.close();
console.log(`Alle ${n} Download-Tests bestanden.`);
process.exit(0);
