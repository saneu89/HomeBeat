// Selbsttest für Abbrüche, tote Wege, Hörproben, Benachrichtigung (Plan v9.1, E1–E3): `node scripts/check-playback.mts`
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { UnifiedItem } from '../src/types/UnifiedItem.ts';

const { AudioPlayerService } = await import('../src/services/AudioPlayerService.ts');
const { DownloadService, DEFAULT_DOWNLOAD_SETTINGS } = await import('../src/services/DownloadService.ts');
const { StreamResolver } = await import('../src/services/StreamResolver.ts');
const { playbackErrorLines, recentPlaybackErrors, recentStarts } = await import('../src/services/errorLog.ts');
const { playbackSettings } = await import('../src/services/playbackSettings.ts');
const { playerStore } = await import('../src/services/playerStore.ts');
const { deadWays, HOST_UNREACHABLE, isTooShort, isTooSmall, trueDuration } = await import('../src/services/streams/health.ts');
const { playerHeaders } = await import('../src/services/streams/playerHeaders.ts');
const { otherHosts } = await import('../src/providers/youtube/streams.ts');
const pot = await import('../src/providers/youtube/poToken.ts');
const { getProvider } = await import('../src/providers/index.ts');
const { getDb } = await import('../src/database/db.ts');
const { getCachedPlay } = await import('../src/database/playCacheRepo.ts');
type Player = { queue: { mediaId: string; url: string | { uri: string; headers?: Record<string, string> } }[]; seeks: number[]; playing: boolean; position: number; duration: number; buffered?: number; state: string; sleep: number | null; remote: Record<string, (cmd: object) => unknown> };
const { player, emit } = (await import('@rntp/player')) as unknown as { player: Player; emit: (event: string, data: object) => void };

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);
const song = (name: string, more: Partial<UnifiedItem> = {}): UnifiedItem => ({
  id: `yt:${name}`, type: 'track', title: name, artist: 'Band', durationSec: 225, source: 'yt', isLive: false, isExplicit: false, ...more,
});
const until = async (what: string, done: () => unknown) => {
  for (let i = 0; i < 300; i++) if (await done()) return;
    else await new Promise((r) => setTimeout(r, 10));
  assert.fail(`Zeitüberschreitung: ${what}`);
};
const pause = () => new Promise((r) => setTimeout(r, 50));

// Keine anderen Quellen; YouTube-Wege lassen sich einzeln ausschalten.
for (const id of ['jiosaavn', 'audius', 'sc'] as const) {
  const p = getProvider(id);
  if (p) p.isAvailable = () => false;
}
const yt = getProvider('yt')!;
const broken = new Set<string>();
const tried: string[] = [];
let length: number | undefined;
let version = 0;
yt.streamAttempts = (item: UnifiedItem) =>
  ['yt-direct:YTMUSIC', 'yt-direct:TV', 'yt-direct:IOS'].map((key) => ({
    key,
    resolve: async () => {
      tried.push(key);
      if (broken.has(key)) throw new Error('YouTube: LOGIN_REQUIRED');
      return { url: `https://t/${item.title}/${key}?v=${++version}`, source: 'yt' as const, via: key, isLocal: false, durationSec: length, checked: true, sizeBytes: 4e6, expiresAt: Date.now() + 60_000 };
    },
  }));
yt.fallbackStreamAttempts = () => [];
const requests: string[] = [];
globalThis.fetch = (async (url: unknown) => (requests.push(String(url)), new Response('x', { status: 403 }))) as typeof fetch;

await getDb();
await playbackSettings.set({ autoplay: false, wifiQuality: 'normal' });
AudioPlayerService.setup();
const now = () => player.queue[0]?.url as string;

{
  assert.deepEqual([isTooShort(30, 225), isTooShort(222, 225), isTooShort(30, 40), isTooShort(30, undefined), isTooShort(-1, 225)], [true, false, false, false, false]);
  // 30 s mit 128 kbps statt 3:45; JioSaavn nennt 320 und liefert 96 kbps; Opus mit 48 kbps.
  assert.deepEqual([isTooSmall(480_000, 225, 128), isTooSmall(2_700_000, 225, 320), isTooSmall(1_350_000, 225, 48), isTooSmall(480_000, 225, undefined)], [true, false, false, true]);
  ok('Hörproben an Länge oder Dateigröße erkannt, ganze Songs nicht');
}

{
  for (const way of ['yt-direct:TV', 'yt-direct:YTMUSIC', 'yt-direct:frisch', 'audius:stream', 'match:yt:yt-direct:IOS']) for (const s of ['a', 'b']) deadWays.noteFailure(way, s, 1000);
  deadWays.noteFailure('piped:0', 'a', 1000);
  deadWays.noteFailure('piped:0', 'a', 1000);
  const dead = (t: number) => ['yt-direct:TV', 'match:yt:yt-direct:TV', 'yt-direct:IOS', 'yt-direct:YTMUSIC', 'yt-direct:frisch', 'audius:stream', 'piped:0'].filter((k) => deadWays.isDead(k, t));
  assert.deepEqual(dead(2000), ['yt-direct:TV', 'match:yt:yt-direct:TV', 'yt-direct:IOS']);
  assert.deepEqual(dead(1000 + 10 * 60_000), []);
  deadWays.clear();
  ok('Tote Wege: nach zwei Songs 10 Minuten Pause, Hauptwege nie');
}

// Abbruch: erst derselbe Weg mit neuer Adresse an derselben Stelle, danach der nächste.
{
  await AudioPlayerService.playItems([song('a')]);
  player.playing = true;
  emit('IsPlayingChanged', {});
  assert.match(recentStarts()[0].message, /bis zum ersten Ton/);
  const first = now();
  player.position = 80;
  emit('PlaybackError', { code: 'source', message: 'Response code: 403' });
  await until('erneuert', () => now() !== first);
  assert.match(now(), /YTMUSIC/);
  assert.equal(player.seeks.at(-1), 80);
  const second = now();
  player.position = 85;
  emit('PlaybackError', { code: 'source', message: 'Response code: 403' });
  await until('nächster Weg', () => now() !== second);
  assert.match(now(), /yt-direct:TV/);
  assert.equal(player.seeks.at(-1), 85);
  await pause();
  assert.match(recentPlaybackErrors()[1].message, /Unterbrochen bei 1:20/);
  assert.ok(recentPlaybackErrors()[1].details.some((d) => /weiter über yt-direct:YTMUSIC/.test(d)));
  assert.match(playbackErrorLines().join('\n'), /Bytes 0-65535: HTTP 403/);
  ok('Abbruch mitten im Song: gleicher Weg neu, dann nächster, immer an derselben Stelle');
}

// Kein Weg mehr: anhalten; „Erneut versuchen“ macht dort weiter, wo der Song abbrach.
{
  ['yt-direct:YTMUSIC', 'yt-direct:TV', 'yt-direct:IOS'].forEach((w) => broken.add(w));
  player.position = 90;
  emit('PlaybackError', { code: 'source', message: 'weg' });
  await until('angehalten', () => playerStore.get().error);
  broken.clear();
  await AudioPlayerService.retry();
  assert.equal(playerStore.get().error, null);
  assert.equal(player.seeks.at(-1), 90);
  ok('Nach dem Anhalten geht es an derselben Stelle weiter');
}

// Ruckeln: YouTube bremst Abrufe ohne Range, deshalb gibt der Player immer eins mit. Andere Adressen bleiben, wie sie sind.
{
  const base = { source: 'yt' as const, via: '', isLocal: false, expiresAt: 0, headers: { 'User-Agent': 'x' } };
  const gv = 'https://rr2---sn-a.googlevideo.com/videoplayback?x=1';
  assert.deepEqual(playerHeaders({ ...base, url: gv }), { 'User-Agent': 'x', Range: 'bytes=0-' });
  assert.deepEqual(playerHeaders({ ...base, url: gv, mimeType: 'application/x-mpegURL' }), base.headers);
  assert.deepEqual(playerHeaders({ ...base, url: 'https://audius.co/a?u=googlevideo.com' }), base.headers);
  const usual = yt.streamAttempts;
  yt.streamAttempts = () => [{ key: 'yt-direct:YTMUSIC', resolve: async () => ({ ...base, url: gv, checked: true, expiresAt: Date.now() + 60_000 }) }];
  await AudioPlayerService.playItems([song('range')]);
  assert.deepEqual(player.queue[0].url, { uri: gv, headers: { 'User-Agent': 'x', Range: 'bytes=0-' } });

  // Ladekreis mitten im Song steht im Protokoll, nach einem Sprung nicht.
  emit('IsPlayingChanged', {});
  player.playing = true;
  emit('IsPlayingChanged', {});
  Object.assign(player, { position: 36, buffered: 46 });
  emit('PlaybackStateChanged', { state: 'Buffering' });
  emit('PlaybackStateChanged', { state: 'Ready' });
  AudioPlayerService.seekTo(100);
  emit('PlaybackStateChanged', { state: 'Buffering' });
  emit('PlaybackStateChanged', { state: 'Ready' });
  const details = recentStarts()[0].details;
  assert.deepEqual(details.filter((d) => /Nachgeladen/.test(d)), ['Nachgeladen bei 0:36: 0.0 s (danach 10 s Vorrat)']);
  assert.ok(details.some((d) => /Player bis zum ersten Ton \d+ ms/.test(d)));
  yt.streamAttempts = usual;
  ok('Player fragt YouTube mit Range ab, Nachladen wird festgehalten');
}

// Server nicht auffindbar: anderer Server, zählt nicht als toter Weg.
{
  const url = 'https://rr2---sn-tot.googlevideo.com/videoplayback?mn=sn-tot,sn-zwei&fvip=5&n=1';
  assert.deepEqual(otherHosts(url), [url.replace('rr2---sn-tot', 'rr5---sn-zwei'), url.replace('rr2---sn-tot', 'redirector')]);
  assert.deepEqual(otherHosts('https://audius.co/a'), []);
  const usual = yt.streamAttempts;
  yt.streamAttempts = () => [{ key: 'yt-direct:TV', resolve: async () => { throw new Error(`${HOST_UNREACHABLE}: rr2 (HTTP 403 zuvor)`); } }];
  for (const s of ['h1', 'h2', 'h3']) await StreamResolver.resolve(song(s)).catch(() => undefined);
  assert.equal(deadWays.isDead('yt-direct:TV'), false);
  yt.streamAttempts = usual;
  ok('Nicht erreichbarer YouTube-Server: anderer Server, Weg gilt nicht als tot');
}

// PO-Token: antwortet die WebView nicht mehr, sofort eine neue.
{
  let pages = 0;
  let silent = false;
  const quality: string[] = [];
  const open = () => {
    const page = ++pages;
    pot.registerPoTokenWebView((js) => {
      const [, fn, id] = /window\.(\w+)\((\d+)/.exec(js)!;
      if (fn === 'hbMint' && silent && page === 1) return;
      setTimeout(() => pot.handlePoTokenMessage(JSON.stringify({ id: Number(id), ok: true, value: `${fn}-${page}` })), 1);
    }, () => setTimeout(open, 1));
  };
  const before = globalThis.fetch;
  globalThis.fetch = (async (u: string) => Response.json(u.endsWith('Create') ? [[null, ['js'], null, null, 'programm', 'name']] : [quality.shift() ?? 'g'.repeat(84), 3600])) as typeof fetch;
  open();
  assert.equal(await pot.getPoToken('a'), 'hbMint-1');
  silent = true;
  const started = Date.now();
  assert.equal(await pot.getPoToken('b'), 'hbMint-2');
  assert.ok(Date.now() - started < 4000);
  quality.push('s'.repeat(88), 's'.repeat(88));
  pot.resetPoToken();
  assert.equal(await pot.getPoToken('c'), 'hbMint-5'); // Seite 3 und 4 lieferten die schlechte Sorte
  pot.registerPoTokenWebView(null);
  globalThis.fetch = before;
  ok('PO-Token: hängende WebView wird sofort ersetzt, die schlechte Sorte verworfen');
}

// PO-Token-Kennung: Android Desktop-Chrome (unverändert), iOS die echte der WebView; Diagnose nennt nur Längen.
{
  const { Platform } = await import('react-native');
  const agents: string[] = [];
  pot.registerPoTokenWebView((js) => {
    const [, fn, id] = /window\.(\w+)\((\d+)/.exec(js)!;
    setTimeout(() => pot.handlePoTokenMessage(JSON.stringify({ id: Number(id), ok: true, value: fn === 'hbUserAgent' ? 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15' : fn })), 1);
  });
  const before = globalThis.fetch;
  globalThis.fetch = (async (u: string, init: RequestInit) => {
    agents.push((init.headers as Record<string, string>)['User-Agent']);
    return Response.json(u.endsWith('Create') ? [[null, ['js'], null, null, 'programm', 'name']] : ['g'.repeat(84), 3600]);
  }) as typeof fetch;
  pot.resetPoToken();
  await pot.getPoToken('a');
  assert.deepEqual(agents, [pot.PO_TOKEN_USER_AGENT, pot.PO_TOKEN_USER_AGENT]);
  (Platform as { OS: string }).OS = 'ios';
  pot.resetPoToken();
  await pot.getPoToken('b');
  (Platform as { OS: string }).OS = 'android';
  assert.deepEqual(agents.slice(2), ['Mozilla/5.0 (iPhone) AppleWebKit/605.1.15', 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15']);
  const lines = pot.poTokenDiagnostics().join('\n');
  assert.match(lines, /Kennung: Mozilla\/5\.0 \(iPhone\)/);
  assert.match(lines, /1 Versuch\(e\).*Integritäts-Token 84 Zeichen/);
  assert.ok(!lines.includes('g'.repeat(20)));
  pot.registerPoTokenWebView(null);
  globalThis.fetch = before;
  ok('PO-Token-Kennung: Android Chrome, iOS die der WebView; Diagnose ohne Token');
}

// Tote Wege kosten beim dritten Song keine Zeit mehr.
{
  ['yt-direct:YTMUSIC', 'yt-direct:TV'].forEach((w) => broken.add(w));
  for (const s of ['x', 'y', 'z']) {
    tried.length = 0;
    await StreamResolver.resolve(song(s));
  }
  assert.deepEqual(tried, ['yt-direct:YTMUSIC', 'yt-direct:IOS']);
  broken.clear();
  deadWays.clear();
  ok('Toter Weg wird übersprungen');
}

// Hörprobe: schon beim Auflösen und, wenn erst der Player sie erkennt, beim Abspielen.
{
  length = 30;
  await assert.rejects(StreamResolver.resolve(song('probe')), (e: { failures: string[] }) => /nur 30 von 225 s/.test(e.failures[0]));
  length = undefined;
  await AudioPlayerService.playItems([song('probe2')]);
  assert.match(now(), /YTMUSIC/);
  player.duration = 30;
  emit('PlaybackStateChanged', { state: 'Ready' });
  await until('anderer Weg', () => /yt-direct:TV/.test(now()));
  player.duration = 225;
  emit('PlaybackStateChanged', { state: 'Ready' });
  await pause();
  assert.match(now(), /yt-direct:TV/);
  ok('Hörproben werden verworfen, die nächste Quelle übernimmt');
}

// Benachrichtigung: Ende der Warteschlange, Stopp, 30 Minuten Pause.
{
  await AudioPlayerService.playItems([song('ende')]);
  player.playing = true;
  emit('IsPlayingChanged', {});
  player.state = 'Ended';
  requests.length = 0;
  emit('PlaybackStateChanged', { state: 'Ended' });
  await until('geleert', () => player.queue.length === 0);
  await pause();
  assert.equal(await getCachedPlay('yt:ende'), null, 'YouTube-Song nicht noch einmal geladen');
  assert.equal(requests.length, 0);
  player.state = 'Ready';
  await AudioPlayerService.togglePlayPause();
  await until('von vorn', () => player.queue.length === 1);

  player.position = 50;
  player.remote.stop({});
  assert.equal(player.queue.length, 0);
  emit('PlaybackStateChanged', { state: 'Ended' }); // meldet der Player beim Leeren
  await pause();
  assert.equal(player.queue.length, 0);
  let nativePlay = 0;
  await player.remote.play({ performDefault: () => nativePlay++ });
  assert.deepEqual([player.queue.length, player.seeks.at(-1), nativePlay], [1, 50, 0]);

  player.playing = false;
  emit('IsPlayingChanged', {});
  assert.equal(player.sleep, 1800);
  player.playing = true;
  emit('IsPlayingChanged', {});
  assert.equal(player.sleep, null);
  player.playing = false;
  emit('IsPlayingChanged', {});
  player.position = 70;
  emit('SleepTimerTriggered', {});
  assert.equal(player.queue.length, 0);
  AudioPlayerService.togglePlayPause();
  await until('weiter nach Pause', () => player.queue.length === 1);
  assert.equal(player.seeks.at(-1), 70);

  // Ein eingestellter Sleep-Timer hat Vorrang.
  AudioPlayerService.setSleepTimer(30);
  player.sleep = null;
  emit('IsPlayingChanged', {});
  assert.equal(player.sleep, null);
  AudioPlayerService.setSleepTimer('off');
  ok('Benachrichtigung verschwindet am Ende, bei Stopp und nach 30 Minuten; „Play“ macht weiter');
}

// Downloads: neben der Musik nur einer von YouTube.
{
  let open = 0;
  let most = 0;
  const release: (() => void)[] = [];
  globalThis.fetch = (async (_u: unknown, init: RequestInit) => {
    most = Math.max(most, ++open);
    await new Promise<void>((r, j) => (release.push(r), init.signal?.addEventListener('abort', () => j(new Error('abgebrochen')))));
    return new Response(new Uint8Array(1000), { status: 206, headers: { 'content-range': 'bytes 0-999/1000' } });
  }) as typeof fetch;
  globalThis.fetch = ((inner) => (async (u: string, i: RequestInit) => {
    if (!u.startsWith('https://t/')) return new Response('', { status: 404 }); // Liedtexte
    try {
      return await inner(u, i);
    } finally {
      open--;
    }
  }) as typeof fetch)(globalThis.fetch);
  await DownloadService.init();
  await DownloadService.setSettings({ ...DEFAULT_DOWNLOAD_SETTINGS, parallel: 3 });
  DownloadService.setPlaying(false);
  await DownloadService.add(['d1', 'd2', 'd3'].map((s) => song(s)));
  await until('drei gleichzeitig', () => open === 3);
  DownloadService.setPlaying(true);
  await until('nur noch einer', () => open === 1);
  most = 0;
  const all = setInterval(() => release.splice(0).forEach((r) => r()), 10);
  await until('alle fertig', () => ['d1', 'd2', 'd3'].every((s) => DownloadService.infoFor(`yt:${s}`)?.status === 'done'));
  clearInterval(all);
  assert.equal(most, 1);
  ok('Neben der Musik lädt höchstens ein YouTube-Download, danach die übrigen');
}

// ── iPhone: doppelte Länge ───────────────────────────
{
  assert.equal(trueDuration(434, 217, true), 217, '„In the End“ 7:14 statt 3:37');
  assert.equal(trueDuration(434, 217, false), 434, 'Android bleibt unverändert');
  assert.equal(trueDuration(300, 217, true), 300, 'nur beim Doppelten');
  assert.equal(trueDuration(0, 217, true), 217, 'ohne Player-Länge die bekannte');
  assert.equal(trueDuration(434, undefined, true), 434);
  ok('iPhone: doppelt gemeldete Länge wird berichtigt');
}

console.log(`Alle ${n} Tests für das Abspielen bestanden.`);
process.exit(0);
