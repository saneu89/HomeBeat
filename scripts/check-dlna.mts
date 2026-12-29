// Selbsttest für die Wiedergabe auf DLNA-Geräten: `node scripts/check-dlna.mts` (nachgebautes Gerät auf diesem Rechner)
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { UnifiedItem } from '../src/types/UnifiedItem.ts';

const { player, emit } = (await import('@rntp/player')) as unknown as {
  player: { playing: boolean; position: number; duration: number; volume: number; seeks: number[]; state: string };
  emit: (event: string, data?: object) => unknown[];
};
const { native } = (await import('expo')) as unknown as { native: { emit: (event: string, data?: object) => void; served?: { uri: string; mime: string }; renewed?: { path: string; uri: string }; server?: string | null } };
const { dlnaMedia, escapeXml, formatTime, parseDevice, parseTime, syncAction, unescapeXml } = await import('../src/services/dlna/protocol.ts');
const { DlnaService } = await import('../src/services/dlna/DlnaService.ts');
const { dlnaStore } = await import('../src/services/dlna/store.ts');
const { AudioPlayerService } = await import('../src/services/AudioPlayerService.ts');
const { playbackSettings } = await import('../src/services/playbackSettings.ts');
const { playerStore } = await import('../src/services/playerStore.ts');
const { getProvider } = await import('../src/providers/index.ts');
const { getDb } = await import('../src/database/db.ts');

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);
const until = async (done: () => boolean, what: string) => {
  for (let i = 0; i < 300 && !done(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(done(), `Zeitüberschreitung: ${what}`);
};

// ── 1 Reine Logik ────────────────────────────────────
{
  assert.equal(unescapeXml('Rock &amp; Pop &#228; &lt;'), 'Rock & Pop ä <');
  assert.equal(unescapeXml(escapeXml(`"A" & <b> 'c'`)), `"A" & <b> 'c'`);
  assert.equal(formatTime(3725.9), '01:02:05');
  assert.deepEqual([parseTime('0:03:25'), parseTime('01:00:00.500'), parseTime('NOT_IMPLEMENTED'), parseTime(null)], [205, 3600, null, null]);
  assert.equal(dlnaMedia({ url: 'https://x/a', mimeType: 'audio/webm; codecs="opus"' }), null);
  assert.equal(dlnaMedia({ url: 'file:///a/lied.ogg' }), null);
  assert.equal(dlnaMedia({ url: 'https://x/a.m3u8?x=1' }), null);
  assert.equal(dlnaMedia({ url: 'https://x/a', mimeType: 'audio/mp4; codecs="mp4a.40.2"' })?.mime, 'audio/mp4');
  assert.equal(dlnaMedia({ url: 'content://media/1', codec: 'flac' })?.extension, 'flac');
  assert.equal(dlnaMedia({ url: 'http://radio/stream' })?.mime, 'audio/mpeg');
  ok('Formate, Zeiten und Sonderzeichen');

  const base = { state: 'PLAYING', device: 50, local: 50, duration: 200, localPlaying: true, isLive: false, started: true, pendingSeek: null };
  assert.equal(syncAction(base).do, 'none');
  assert.deepEqual(syncAction({ ...base, device: 46 }), { do: 'seekLocal', to: 46 });
  assert.equal(syncAction({ ...base, device: null }).do, 'none');
  assert.deepEqual(syncAction({ ...base, pendingSeek: 90 }), { do: 'seekDevice', to: 90 });
  assert.equal(syncAction({ ...base, state: 'PAUSED_PLAYBACK' }).do, 'pause');
  assert.equal(syncAction({ ...base, localPlaying: false }).do, 'play', 'am Gerät weitergespielt');
  assert.equal(syncAction({ ...base, state: 'STOPPED' }).do, 'pause');
  assert.equal(syncAction({ ...base, state: 'STOPPED', local: 195 }).do, 'none', 'kurz vor Schluss zu Ende spielen');
  assert.equal(syncAction({ ...base, state: 'STOPPED', started: false }).do, 'none', 'noch nicht angefangen');
  assert.equal(syncAction({ ...base, state: 'TRANSITIONING' }).do, 'none');
  ok('Abgleich zwischen Handy und Gerät');
}

// ── Nachgebautes Gerät ───────────────────────────────
const device = { state: 'NO_MEDIA_PRESENT', time: '0:00:00', volume: 30, fixedVolume: false, calls: [] as string[], uri: '', meta: '', busy: false };
const server = createServer((req, res) => {
  if (req.url === '/desc.xml') {
    return res.end(`<root><device><friendlyName>192.168.1.5 - Sonos One</friendlyName><roomName>K&#252;che</roomName><manufacturer>Sonos</manufacturer><modelName>One</modelName><UDN>uuid:1</UDN>
      <serviceList><service><serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType><controlURL>/cm</controlURL></service></serviceList>
      <deviceList><device><serviceList><service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/rc</controlURL></service>
      <service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>avt/control</controlURL></service></serviceList></device></deviceList></device></root>`);
  }
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const action = String(req.headers.soapaction).replace(/.*#|"/g, '');
    if (!action.startsWith('Get')) device.calls.push(action);
    let answer = '';
    if (action === 'SetAVTransportURI') {
      if (device.busy) {
        device.busy = false;
        res.statusCode = 500;
        return res.end('<s:Fault><errorDescription>Transition not available</errorDescription></s:Fault>');
      }
      device.uri = /<CurrentURI>(.*?)</.exec(body)![1];
      device.meta = unescapeXml(/<CurrentURIMetaData>(.*?)</.exec(body)![1]);
      device.state = 'STOPPED';
    } else if (action === 'Play') device.state = 'PLAYING';
    else if (action === 'Pause') device.state = 'PAUSED_PLAYBACK';
    else if (action === 'Stop') device.state = 'STOPPED';
    else if (action === 'Seek') device.time = /<Target>(.*?)</.exec(body)![1];
    else if (action === 'GetTransportInfo') answer = `<CurrentTransportState>${device.state}</CurrentTransportState>`;
    else if (action === 'GetPositionInfo') answer = `<RelTime>${device.time}</RelTime>`;
    else if (action === 'GetVolume') answer = `<CurrentVolume>${device.volume}</CurrentVolume>`;
    else if (action === 'SetVolume' && !device.fixedVolume) device.volume = Number(/<DesiredVolume>(.*?)</.exec(body)![1]);
    res.end(`<s:Envelope><s:Body><u:${action}Response>${answer}</u:${action}Response></s:Body></s:Envelope>`);
  });
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const location = `http://127.0.0.1:${(server.address() as AddressInfo).port}/desc.xml`;

await getDb();
await playbackSettings.set({ autoplay: false });
const realFetch = globalThis.fetch;
globalThis.fetch = ((url: string, init?: RequestInit) => (String(url).startsWith('http://127.0.0.1') ? realFetch(url, init) : Promise.resolve(new Response(new Uint8Array(1), { status: 206 })))) as typeof fetch;
const song = (name: string): UnifiedItem => ({ id: `yt:${name}`, type: 'track', title: name, artist: 'Rock & Band', durationSec: 200, source: 'yt', isLive: false, isExplicit: false });
const stream = (mimeType: string, key: string) => ({ key, resolve: async () => ({ url: `https://test/${key}`, source: 'yt' as const, via: 'Test', isLocal: false, mimeType, expiresAt: Date.now() + 60_000 }) });
getProvider('yt')!.streamAttempts = () => [stream('audio/webm; codecs="opus"', 'opus'), stream('audio/mp4', 'aac')];
getProvider('yt')!.fallbackStreamAttempts = undefined;
/** Wartet die Ruhezeit nach einem Befehl ab, dann der nächste Abgleich. */
const realNow = Date.now;
let ahead = 0;
Date.now = () => realNow() + ahead;
const tick = async () => {
  ahead += 3000;
  native.emit('onDlnaTick');
  await new Promise((r) => setTimeout(r, 80));
};

AudioPlayerService.setup();

// ── 2 Finden und verbinden ───────────────────────────
{
  assert.equal(parseDevice('<root></root>', location), null);
  assert.equal(parseDevice(`<root><friendlyName>X</friendlyName><service><serviceType>a:AVTransport:1</serviceType><controlURL>http://fremd.example/x</controlURL></service></root>`, location), null, 'Befehle nur an das Gerät selbst');
  await AudioPlayerService.playItems([song('Eins'), song('Zwei')]);
  assert.equal(playerStore.get().nowPlaying?.via, 'Test');
  player.playing = true;
  player.position = 42;
  player.duration = 200;

  await DlnaService.search(true);
  native.emit('onDlnaFound', { location });
  native.emit('onDlnaFound', { location });
  await until(() => dlnaStore.get().devices.length === 1, 'Gerät gefunden');
  const [found] = dlnaStore.get().devices;
  assert.deepEqual([found.name, found.description], ['Küche', 'Sonos One']);
  device.busy = true;
  await DlnaService.connect(found);
  await until(() => device.calls.includes('Play'), 'Gerät spielt');
  assert.deepEqual(device.calls, ['SetAVTransportURI', 'Stop', 'SetAVTransportURI', 'Play'], 'nach „Stop“ noch einmal versucht');
  assert.equal(native.served?.uri, 'https://test/aac', 'Opus wird übersprungen');
  assert.equal(device.uri, 'http://handy:1/lied.m4a');
  assert.ok(device.meta.includes('<dc:creator>Rock &amp; Band</dc:creator>'), device.meta);
  assert.equal(player.volume, 0, 'Handy ist stumm');
  // Der Webserver meldet eine abgelaufene Adresse: frisch auflösen und dieselbe Stelle weiter beliefern.
  native.emit('onMediaExpired', { path: '/unbekannt.m4a' });
  native.emit('onMediaExpired', { path: '/lied.m4a' });
  await until(() => native.renewed?.path === '/lied.m4a', 'Adresse erneuert');
  assert.equal(native.renewed?.uri, 'https://test/aac');
  ok('Gerät finden, verbinden, laufenden Song im passenden Format übergeben, Adresse erneuern');
}

// ── 3 Steuern ────────────────────────────────────────
{
  device.calls = [];
  await tick();
  await until(() => device.calls.includes('Seek'), 'an die alte Stelle springen');
  assert.equal(device.time, '00:00:42');
  player.seeks = [];
  device.time = '0:00:50';
  await tick();
  assert.deepEqual(player.seeks, [50], 'Handy folgt dem Gerät');
  player.position = 50;

  AudioPlayerService.seekTo(120);
  await until(() => device.time === '00:02:00', 'Springen am Gerät');
  player.position = 120;

  player.playing = false;
  player.state = 'Buffering';
  emit('IsPlayingChanged', { isPlaying: false });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(device.state, 'PLAYING', 'kurzes Nachladen auf dem Handy pausiert das Gerät nicht');
  player.state = 'Ready';
  emit('IsPlayingChanged', { isPlaying: false });
  await until(() => device.state === 'PAUSED_PLAYBACK', 'Pause am Gerät');
  player.playing = true;
  emit('IsPlayingChanged', { isPlaying: true });
  await until(() => device.state === 'PLAYING', 'weiter am Gerät');

  device.state = 'PAUSED_PLAYBACK';
  await tick();
  assert.equal(player.playing, false, 'Pause an der Fernbedienung des Geräts');
  assert.equal(await DlnaService.getVolume(), 30);
  assert.equal(await DlnaService.changeVolume(5), 35);
  assert.equal(device.volume, 35);
  // Nimmt das Gerät den Befehl an, ändert aber nichts: Knöpfe weg, „am Gerät einstellen“.
  device.fixedVolume = true;
  assert.equal(await DlnaService.changeVolume(5), null);
  device.fixedVolume = false;
  ok('Springen, Pause, Lautstärke – in beide Richtungen, unwirksame Lautstärke erkannt');
}

// ── 4 Nächster Song, Trennen, Ausfall ────────────────
{
  device.calls = [];
  player.playing = true;
  await AudioPlayerService.skipTo(1);
  await until(() => device.calls.includes('Play'), 'nächster Song');
  assert.ok(device.meta.includes('<dc:title>Zwei</dc:title>'));
  await DlnaService.disconnect();
  assert.equal(device.state, 'STOPPED');
  assert.equal(native.server, null);
  assert.equal(player.playing, false, 'Handy spielt nicht plötzlich laut weiter');
  assert.equal(player.volume, 1);

  await DlnaService.connect(dlnaStore.get().devices[0]);
  await until(() => device.calls.filter((c) => c === 'SetAVTransportURI').length === 2, 'neu verbunden');
  await new Promise((r) => setTimeout(r, 50));
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  for (let i = 0; i < 4; i++) await tick();
  await until(() => dlnaStore.get().state === 'none', 'Ausfall erkannt');
  await assert.rejects(DlnaService.connect(dlnaStore.get().devices[0]));
  assert.equal(dlnaStore.get().state, 'none');
  ok('Songwechsel, Trennen und ausgeschaltetes Gerät');
}

console.log(`Alle ${n} Tests für DLNA bestanden.`);
process.exit(0);
