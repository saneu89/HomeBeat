// Selbsttest für SoundCloud ohne Schlüssel (Plan v9.1, E7): `node scripts/check-soundcloud.mts`
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';

const { soundcloudProvider: sc } = await import('../src/providers/soundcloud.ts');
const { getDb } = await import('../src/database/db.ts');
const { getSetting, setSetting } = await import('../src/database/settingsRepo.ts');

const OLD = 'a'.repeat(32);
const NEW = 'b'.repeat(32);
const version = (preset: string, protocol: string, snipped = false) => ({ url: `https://api-v2.soundcloud.com/media/${preset}`, preset, snipped, format: { protocol } });
const track = (id: number, more: object) => ({ id, title: `Song ${id}`, duration: 200_000, full_duration: 200_000, user: { username: 'Band' }, policy: 'MONETIZE', streamable: true, track_authorization: 'x', ...more });
const tracks = [
  track(1, { media: { transcodings: [version('abr_sq', 'hls'), version('aac_96k', 'hls'), version('aac_160k', 'hls')] } }),
  track(2, { policy: 'SNIP', duration: 30_000, media: { transcodings: [version('mp3_1_0', 'progressive', true)] } }),
  track(3, { media: { transcodings: [version('aac_160k', 'ctr-encrypted-hls')] } }),
  track(4, { duration: 30_000, media: { transcodings: [version('mp3_1_0', 'progressive')] } }),
];
let sites = 0;
let missing = '';
globalThis.fetch = (async (input: string) => {
  const url = new URL(input);
  if (url.host === 'soundcloud.com') {
    sites++;
    return new Response(`<script>[{"hydratable":"apiClient","data":{"id":"${NEW}","isExpiring":false}}]</script>`);
  }
  if (url.searchParams.get('client_id') !== NEW) return new Response('', { status: 401 });
  if (url.pathname === '/search/tracks') return Response.json({ collection: tracks });
  if (url.pathname.startsWith('/tracks/')) return Response.json(tracks[Number(url.pathname.slice(8)) - 1]);
  const preset = url.pathname.slice(7);
  return preset === missing ? new Response('', { status: 404 }) : Response.json({ url: `https://cdn/${preset}` });
}) as typeof fetch;

await getDb();
await setSetting('soundcloudClientId', OLD);
const [a, b] = await Promise.all([sc.search('x'), sc.search('y')]);
assert.deepEqual([a.map((t) => t.id), b.length], [['sc:1'], 1], 'nur ganze, frei abspielbare Songs');
assert.equal(sites, 1, 'abgelaufene client_id genau einmal neu geholt');
assert.equal(await getSetting('soundcloudClientId'), NEW);
console.log('✓ 1 client_id gespeichert, bei Ablehnung neu geholt; Hörproben und Kopiergeschütztes fehlen');

const resolve = (id: number) => sc.streamAttempts!({ ...a[0], id: `sc:${id}` }, 'best')[0].resolve();
assert.deepEqual([(await resolve(1)).url, (await resolve(1)).bitrateKbps, (await resolve(1)).durationSec], ['https://cdn/aac_160k', 160, 200]);
missing = 'aac_160k';
assert.equal((await resolve(1)).url, 'https://cdn/aac_96k');
for (const id of [2, 3, 4]) await assert.rejects(resolve(id), /Hörprobe oder kopiergeschützt/);
console.log('✓ 2 Beste Fassung zuerst, fehlende übersprungen, Hörproben nie gespielt');
process.exit(0);
