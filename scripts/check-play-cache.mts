// Selbsttest für den Hör-Cache: `node scripts/check-play-cache.mts`
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { UnifiedItem } from '../src/types/UnifiedItem.ts';

const { AudioPlayerService } = await import('../src/services/AudioPlayerService.ts');
const { PlayCache } = await import('../src/services/PlayCache.ts');
const { playbackSettings } = await import('../src/services/playbackSettings.ts');
const { playerStore } = await import('../src/services/playerStore.ts');
const { searchStoredTracks, getCachedPlay } = await import('../src/database/playCacheRepo.ts');
const { getProvider, PROVIDERS } = await import('../src/providers/index.ts');
PROVIDERS.find((p) => p.id === 'jamendo')!.isAvailable = () => true;
const { replaceTrack } = await import('../src/database/importRepo.ts');
const { getDb, moveFileUris } = await import('../src/database/db.ts');
const { files } = (await import('expo-file-system')) as unknown as { files: Map<string, Uint8Array> };
const { setNetwork } = (await import('expo-network')) as unknown as { setNetwork: (s: { type: string }) => void };
const { player, emit } = (await import('@rntp/player')) as unknown as {
  player: { queue: { mediaId: string; url: string }[]; active: number };
  emit: (event: string, data: object) => void;
};

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);
const song = (name: string, more: Partial<UnifiedItem> = {}): UnifiedItem => ({
  id: `jamendo:${name}`, type: 'track', title: name, artist: 'Testband', durationSec: 200, source: 'jamendo', isLive: false, isExplicit: false, ...more,
});
const MB = 1024 * 1024;
const SIZE = 3 * MB;

// Ersatz-Quelle: jeder Abruf liefert eine neue Adresse, die Datei kommt in Range-Blöcken.
let resolves = 0;
getProvider('jamendo')!.streamAttempts = (item: UnifiedItem) => [
  { key: 'jamendo:TEST', resolve: async () => ({ url: `https://test/${item.title}?v=${++resolves}`, source: 'jamendo', via: 'Test', isLocal: false, mimeType: 'audio/webm', loudnessDb: 4, expiresAt: Date.now() + 60_000 }) },
];
let onFetch = () => undefined as void;
globalThis.fetch = (async (_url: unknown, init: RequestInit = {}) => {
  onFetch();
  const [, from, to] = /bytes=(\d+)-(\d+)/.exec((init.headers as Record<string, string>).Range)!;
  const end = Math.min(Number(to), SIZE - 1);
  return new Response(new Uint8Array(end - Number(from) + 1), { status: 206, headers: { 'content-range': `bytes ${from}-${end}/${SIZE}` } });
}) as typeof fetch;

await getDb();
AudioPlayerService.setup();
const cached = async (name: string) => !!(await getCachedPlay(`jamendo:${name}`));
/** Wartet, bis alle angestoßenen Ladevorgänge durch sind. */
const settled = async () => {
  await new Promise((r) => setTimeout(r, 20));
  await PlayCache.keep(song('egal', { type: 'mix' }));
  await (PlayCache.keep(song('egal', { isLive: true })), new Promise((r) => setTimeout(r, 60)));
};
const until = async (done: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 200; i++) if (await done()) return;
    else await new Promise((r) => setTimeout(r, 10));
  assert.fail('Zeitüberschreitung im Test');
};
const advance = (reason: string) => {
  const item = player.queue[1];
  player.active = 1;
  emit('MediaItemTransition', { item, reason });
  player.active = 0;
};

// 1. Nur zu Ende gehörte Songs, und beim nächsten Mal hat die Datei Vorrang – ohne neuen Abruf.
{
  await AudioPlayerService.playItems([song('a'), song('b'), song('c')]);
  await until(() => player.queue.length === 2);
  advance('auto');
  await until(() => cached('a'));
  await until(() => player.queue.length === 2);
  advance('seek'); // „Weiter“ gedrückt
  await settled();
  assert.equal(await cached('b'), false, 'übersprungen → nicht gespeichert');
  emit('PlaybackStateChanged', { state: 'Ended' });
  await until(() => cached('c'));
  const before = resolves;
  await AudioPlayerService.playItems([song('a')]);
  assert.match(player.queue[0].url, /^file:.*cache\/songs\//);
  assert.equal(resolves, before);
  assert.equal(playerStore.get().nowPlaying?.badge, 'JAM', 'kein Download-Kürzel');
  emit('PlaybackStateChanged', { state: 'Ended' });
  await settled();
  assert.equal(resolves, before, 'aus dem Cache gespielt → nicht noch einmal laden');
  ok('Zu Ende gehörte Songs werden gespeichert und danach ohne Abruf gespielt');
}

// 2. Nur im WLAN; fällt es mitten im Laden weg, bleibt keine halbe Datei.
{
  const count = files.size;
  setNetwork({ type: 'CELLULAR' });
  await PlayCache.keep(song('d'));
  setNetwork({ type: 'WIFI' });
  let calls = 0;
  onFetch = () => void (++calls === 4 && setNetwork({ type: 'CELLULAR' }));
  await PlayCache.keep(song('d'));
  onFetch = () => undefined;
  setNetwork({ type: 'WIFI' });
  assert.ok(calls >= 4);
  assert.equal(await cached('d'), false);
  assert.equal(files.size, count);
  await PlayCache.keep(song('d'));
  assert.ok(await cached('d'), 'ein Fehler blockiert die nächsten nicht');
  ok('Nur im WLAN, Abbruch hinterlässt nichts');
}

// 3. Cache-Größe: am längsten nicht gehörte Songs fallen weg.
{
  await (await getDb()).runAsync("UPDATE play_cache SET last_used = CASE track_id WHEN 'jamendo:c' THEN 1 WHEN 'jamendo:a' THEN 2 ELSE 3 END");
  await AudioPlayerService.playItems([song('c')]); // c wieder gehört → jetzt ist a am ältesten
  await playbackSettings.set({ cacheMB: 7 as never });
  await PlayCache.trim();
  assert.deepEqual([await cached('a'), await cached('c'), await cached('d')], [false, true, true]);
  assert.equal([...files.keys()].filter((f) => f.includes('/songs/')).length, 2, 'auch die Datei ist weg');
  ok('Cache-Größe: älteste zuerst gelöscht');
}

// 4. Offline-Modus: spielbar und in der Suche; von Android gelöschte Datei fällt sauber weg.
{
  await playbackSettings.set({ offlineMode: true });
  assert.deepEqual((await searchStoredTracks('testband')).map((t) => t.title).sort(), ['c', 'd']);
  await AudioPlayerService.playItems([song('c'), song('a'), song('d')]);
  assert.deepEqual(playerStore.get().queue.map((e) => e.item.title), ['c', 'd']);
  await playbackSettings.set({ offlineMode: false });
  for (const f of [...files.keys()]) if (f.includes('/d-') || f.includes('jamendo_d')) files.delete(f);
  assert.equal(await cached('d'), false);
  ok('Offline-Modus nutzt den Hör-Cache');
}

// 5. Cache leeren, auch während ein Song lädt.
{
  const running = PlayCache.keep(song('e'));
  await PlayCache.clear();
  await running;
  assert.equal([...files.keys()].filter((f) => f.includes('/songs/')).length, 0);
  assert.equal(await cached('c') || (await cached('e')), false);
  await PlayCache.keep(song('e'));
  assert.ok(await cached('e'));
  // Import-Abgleich ersetzt die Song-ID: Der Eintrag zieht mit um.
  await replaceTrack('jamendo:e', song('neu'));
  assert.deepEqual([await cached('e'), await cached('neu')], [false, true]);
  ok('Cache leeren, Umzug beim Import-Abgleich');
}

// 6. iPhone: neuer App-Ordner nach dem Installieren → Dateiadressen ziehen mit um.
{
  const db = await getDb();
  const app = (id: string) => `file:///var/mobile/Containers/Data/Application/${id}`;
  await db.runAsync('UPDATE play_cache SET file_uri = ?', `${app('ALT')}/Library/Caches/songs/neu.m4a`);
  await db.runAsync("INSERT INTO downloads (track_id, status, file_uri, created_at, updated_at) VALUES ('jamendo:neu', 'done', ?, 1, 1)", `${app('ALT')}/Documents/downloads/neu.m4a`);
  for (let i = 0; i < 2; i++) await moveFileUris(db, `${app('NEU')}/Documents/`);
  const uris = await db.getFirstAsync('SELECT c.file_uri AS cache, d.file_uri AS download, d.artwork_uri AS cover FROM play_cache c JOIN downloads d USING (track_id)');
  assert.deepEqual(uris, { cache: `${app('NEU')}/Library/Caches/songs/neu.m4a`, download: `${app('NEU')}/Documents/downloads/neu.m4a`, cover: null });
  ok('iPhone: Dateien bleiben nach dem Neuinstallieren auffindbar');
}

console.log(`Alle ${n} Tests für den Hör-Cache bestanden.`);
process.exit(0);
