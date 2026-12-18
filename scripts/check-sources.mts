// Selbsttest für Podcast-Feeds, doppelte Podcasts und FLAC („Beste“): `node scripts/check-sources.mts` (ohne Netz)
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { UnifiedItem } from '../src/types/UnifiedItem.ts';

const { parseFeed } = await import('../src/providers/rss.ts');
const { flacFor } = await import('../src/providers/archive.ts');
const { PROVIDERS } = await import('../src/providers/index.ts');
const { mergeDuplicates } = await import('../src/services/searchRanking.ts');
const { StreamResolver } = await import('../src/services/StreamResolver.ts');
const { codecLabel } = await import('../src/utils/format.ts');

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);
const item = (id: string, more: Partial<UnifiedItem> = {}): UnifiedItem => ({
  id, type: 'track', title: 'Lied', artist: 'Band', source: id.split(':')[0] as UnifiedItem['source'], durationSec: 200, isLive: false, isExplicit: false, ...more,
});

const feed = parseFeed(`<rss><channel><title>Sendung</title><description><![CDATA[<p>Worum es geht</p>]]></description>
<item><title><![CDATA[Tom & Jerry]]></title><guid isPermaLink="false">abc/1</guid><pubDate>Wed, 09 Dec 2026 15:32:59 +0000</pubDate>
<enclosure length="5" type='audio/mpeg' url='https://x.de/1.mp3?a=1&amp;b=2'/><itunes:duration>01:02:03</itunes:duration><itunes:image href="https://x.de/1.jpg"/></item>
<item><title>Nur Text</title><guid>2</guid></item>
<item><title>Video</title><enclosure url="https://x.de/v.mp4" type="video/mp4"/></item>
<item><title>Q &amp; A</title><enclosure url="https://x.de/3.mp3" type="audio/mpeg"/><itunes:duration>95</itunes:duration></item></channel></rss>`);
assert.deepEqual(feed.episodes, [
  { guid: 'abc/1', title: 'Tom & Jerry', url: 'https://x.de/1.mp3?a=1&b=2', mimeType: 'audio/mpeg', durationSec: 3723, year: 2026, artworkUrl: 'https://x.de/1.jpg' },
  { guid: 'https://x.de/3.mp3', title: 'Q & A', url: 'https://x.de/3.mp3', mimeType: 'audio/mpeg', durationSec: 95, year: undefined, artworkUrl: undefined },
]);
assert.equal(feed.description, '<p>Worum es geht</p>');
assert.deepEqual(parseFeed('<html>kaputt').episodes, []);
ok('RSS-Feed: Titel, Dauer, Adresse; Folgen ohne Ton fallen weg');

const pod = (id: string, title: string, feedUrl?: string, artist = 'X') => item(id, { type: 'podcast', title, artist, feedUrl });
const merged = mergeDuplicates({
  topHit: null,
  items: [pod('fyyd:1', 'Lage', 'https://a.de/feed/'), pod('itunes:1', 'Lage der Nation', 'http://www.A.de/feed'), pod('itunes:2', 'Hack'), pod('fyyd:2', 'hack'), pod('itunes:3', 'Hack', undefined, 'Andere')],
} as never);
assert.deepEqual(merged.items.map((i) => i.id), ['fyyd:1', 'itunes:2', 'itunes:3']);
ok('Derselbe Podcast aus zwei Verzeichnissen erscheint einmal');

const files = [
  { name: 'a.flac', format: 'Flac' }, { name: 'a.mp3', format: 'VBR MP3', original: 'a.flac' },
  { name: 'b.shn', format: 'Shorten' }, { name: 'b_vbr.mp3', format: 'VBR MP3', original: 'b.shn' }, { name: 'b.flac', format: '24bit Flac', original: 'b.shn' },
  { name: 'c.mp3', format: 'VBR MP3' }, { name: 'c.flac', format: 'Flac', original: 'c.wav' },
  { name: 'd.mp3', format: 'VBR MP3' }, { name: 'd.flac', format: 'Flac', original: 'd.mp3' },
];
assert.deepEqual(['a.mp3', 'b_vbr.mp3', 'c.mp3', 'd.mp3'].map((f) => flacFor(files, f)), ['a.flac', 'b.flac', 'c.flac', undefined]);
ok('FLAC-Fassung im Internet Archive gefunden, aus MP3 erzeugte zählt nicht');

// Jamendo hat den Song als FLAC, ein anderer Song des Künstlers passt nicht.
const getProvider = (id: string) => PROVIDERS.find((p) => p.id === id)!;
const jamendo = getProvider('jamendo');
const yt = getProvider('yt');
let asked = 0;
jamendo.isAvailable = () => true;
jamendo.losslessTracks = async () => (asked++, [item('jamendo:7'), item('jamendo:8', { title: 'Ganz anders' })]);
getProvider('archive').losslessTracks = async () => { throw new Error('offline'); };
yt.streamAttempts = () => [{ key: 'yt-direct:X', resolve: async () => ({ url: 'https://yt/x', source: 'yt', via: 'YT', isLocal: false, codec: 'opus', bitrateKbps: 160, expiresAt: Date.now() + 1e6 }) }];
globalThis.fetch = (async () => new Response('x', { status: 206, headers: { 'content-range': 'bytes 2097152-2097407/25000000' } })) as never;

// Der angetippte Song wartet nicht auf die FLAC-Suche, der nächste schon.
assert.equal((await StreamResolver.resolve(item('yt:1'), { quality: 'best' })).attemptKey, 'yt-direct:X');
StreamResolver.invalidate('yt:1');
const best = await StreamResolver.resolve(item('yt:1'), { quality: 'best', lossless: 'wait' });
assert.deepEqual([best.attemptKey, best.stream.codec, best.stream.bitrateKbps], ['flac:jamendo:flac', 'flac', 1000]);
assert.equal((await StreamResolver.resolve(item('yt:1'), { quality: 'high' })).attemptKey, 'yt-direct:X');
assert.equal((await StreamResolver.resolve(item('yt:2', { title: 'Unbekannt' }), { quality: 'best' })).attemptKey, 'yt-direct:X');
assert.equal((await StreamResolver.resolve(item('yt:3', { durationSec: 260 }), { quality: 'best' })).attemptKey, 'yt-direct:X');
assert.equal(asked, 1);
ok('„Beste“ nimmt FLAC nur für genau denselben Song und fragt je Künstler einmal; Bitrate aus der Dateigröße');

assert.deepEqual(['flac', 'mp4a.40.2', 'opus', 'mp3'].map(codecLabel), ['FLAC', 'AAC', 'Opus', 'MP3']);
ok('Formatnamen');
