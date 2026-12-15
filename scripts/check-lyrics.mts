// Selbsttest für die Liedtexte: `node scripts/check-lyrics.mts` (ohne Netz, fetch wird ersetzt)
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { UnifiedItem } from '../src/types/UnifiedItem.ts';

const { activeLine, parseLrc, pickLyrics } = await import('../src/services/lyrics.ts');
const { loadLyrics } = await import('../src/services/LyricsService.ts');
const { clearLyrics } = await import('../src/database/lyricsRepo.ts');
const { queueDownloads } = await import('../src/database/downloadRepo.ts');
const { upsertTrack } = await import('../src/database/trackRepo.ts');
const { playbackSettings } = await import('../src/services/playbackSettings.ts');
const { getDb } = await import('../src/database/db.ts');

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);
const song = (title: string, more: Partial<UnifiedItem> = {}): UnifiedItem => ({
  id: `yt:${title}`, type: 'track', title, artist: 'Testband', durationSec: 200, source: 'yt', isLive: false, isExplicit: false, ...more,
});

// ── 1 LRC ────────────────────────────────────────────
{
  const lines = parseLrc('[ar:Testband]\r\n[00:12.50] Erste <00:13.00>Zeile\r\n[01:02:25][00:20.00]Refrain\r\n[00:15]\r\nkaputt\r\n');
  assert.deepEqual(lines, [
    { timeSec: 12.5, text: 'Erste Zeile' },
    { timeSec: 15, text: '' },
    { timeSec: 20, text: 'Refrain' },
    { timeSec: 62.25, text: 'Refrain' },
  ]);
  assert.deepEqual([0, 12.5, 19.9, 20, 500].map((t) => activeLine(lines, t)), [-1, 0, 1, 2, 3]);
  assert.equal(activeLine([], 5), -1);
  ok('Zeitmarken: Schreibweisen, Sortierung, laufende Zeile');
}

// ── 2 Auswahl ────────────────────────────────────────
{
  const entry = (more: object) => ({ trackName: 'Lied', artistName: 'Testband', duration: 200, plainLyrics: 'einfach', syncedLyrics: '[00:01.00] a', ...more });
  const pick = (...e: object[]) => pickLyrics(song('Lied'), e as Parameters<typeof pickLyrics>[1]);
  assert.equal(pick(entry({ artistName: 'Andere' }), entry({ trackName: 'Ganz anders' })), null, 'fremder Song');
  assert.equal(pick(entry({ duration: 230 }))?.synced, null, 'andere Länge: Zeitmarken passen nicht');
  assert.equal(pick(entry({ duration: 230 }))?.plain, 'einfach', 'der Text aber schon');
  assert.equal(pick(entry({ duration: 230 }), entry({ duration: 202, syncedLyrics: '[00:02.00] b' }))?.synced, '[00:02.00] b');
  assert.equal(pick(entry({ trackName: 'Lied (Live)' })), null, 'Live-Fassung');
  ok('Nur der richtige Song, Zeitmarken nur bei gleicher Länge');
}

// ── 3 Laden und Zwischenspeichern ────────────────────
{
  await getDb();
  let requests: URL[] = [];
  let answer: (url: URL) => Response = () => new Response('', { status: 404 });
  globalThis.fetch = (async (input: string) => {
    const url = new URL(input);
    requests.push(url);
    return answer(url);
  }) as typeof fetch;
  const hit = { trackName: 'A', artistName: 'Testband', duration: 200, plainLyrics: 'eins', syncedLyrics: '[00:01.00] eins' };
  answer = (url) => (url.pathname === '/api/get' ? Response.json(hit) : Response.json([]));
  assert.deepEqual((await loadLyrics(song('A')))?.lines, [{ timeSec: 1, text: 'eins' }]);
  assert.equal(requests[0].searchParams.get('duration'), '200');
  assert.equal(requests.length, 1);
  await loadLyrics(song('A', { id: 'deezer:1', source: 'deezer' }));
  assert.equal(requests.length, 1, 'gleicher Song aus anderer Quelle kommt aus dem Zwischenspeicher');

  answer = (url) => (url.pathname === '/api/get' ? new Response('', { status: 404 }) : Response.json([]));
  assert.equal(await loadLyrics(song('Ohne')), null);
  requests = [];
  assert.equal(await loadLyrics(song('Ohne')), null);
  assert.equal(requests.length, 0, 'nicht Gefundenes wird nicht ständig neu gesucht');

  answer = () => new Response('', { status: 500 });
  await assert.rejects(loadLyrics(song('Fehler')), /HTTP 500/);
  requests = [];
  await assert.rejects(loadLyrics(song('Fehler')));
  assert.ok(requests.length > 0, 'ein Ausfall gilt nicht als „kein Text“');

  requests = [];
  assert.equal(await loadLyrics(song('Sender', { type: 'station', isLive: true })), null);
  await playbackSettings.set({ offlineMode: true });
  assert.equal(await loadLyrics(song('Neu')), null);
  assert.ok(await loadLyrics(song('A')), 'gespeicherter Text auch offline');
  assert.equal(requests.length, 0);
  await playbackSettings.set({ offlineMode: false });

  answer = () => Response.json({ ...hit, trackName: 'B' });
  await loadLyrics(song('B'));
  await upsertTrack(song('B'));
  await queueDownloads([song('B')]);
  await clearLyrics();
  requests = [];
  assert.ok(await loadLyrics(song('B')), 'Text eines Downloads übersteht „Cache leeren“');
  assert.equal(requests.length, 0);
  answer = () => Response.json(hit);
  await loadLyrics(song('A'));
  assert.equal(requests.length, 1, 'alles andere ist weg');
  ok('Liedtexte: laden, zwischenspeichern, offline, „Cache leeren“');
}

console.log('lyrics: ok');
process.exit(0);
