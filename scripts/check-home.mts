// Selbsttest für Startseite, Lieblingskünstler, Empfehlungen und Autoplay: `node scripts/check-home.mts`
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { Release } from '../src/services/home.ts';
import type { UnifiedItem } from '../src/types/UnifiedItem.ts';

const { artistTaste, countdown, greeting, HOME_SECTIONS, isoDay, parseLayout, releasesFor, shortDate } = await import('../src/services/home.ts');
const { loadHome, loadHomeList, setHomeLayout } = await import('../src/services/HomeService.ts');
const { RecommendationService } = await import('../src/services/RecommendationService.ts');
const { AudioPlayerService } = await import('../src/services/AudioPlayerService.ts');
const { playbackSettings } = await import('../src/services/playbackSettings.ts');
const { playerStore } = await import('../src/services/playerStore.ts');
const { privateSession } = await import('../src/services/privacy.ts');
const { followStore, followedAs, toggleFollow } = await import('../src/services/followStore.ts');
const { toast } = await import('../src/services/toastStore.ts');
const { getPosition, ownPlaylistItem, getRecentItems, savePosition } = await import('../src/database/recentRepo.ts');
const { recordPlay, upsertTrack } = await import('../src/database/trackRepo.ts');
const { clearHistory } = await import('../src/database/searchRepo.ts');
const { createPlaylist, deletePlaylist } = await import('../src/database/playlistRepo.ts');
const { exportLibrary } = await import('../src/database/backupRepo.ts');
const { parseBackup, restoreBackup } = await import('../src/services/BackupService.ts');
const { parseImportFiles } = await import('../src/services/importParser.ts');
const { replaceTrack } = await import('../src/database/importRepo.ts');
const { getProvider } = await import('../src/providers/index.ts');
const { getDb } = await import('../src/database/db.ts');
const { player, emit } = (await import('@rntp/player')) as unknown as {
  player: { queue: { mediaId: string }[]; active: number; seeks: number[]; position: number; duration: number; state: string };
  emit: (event: string, data?: object) => void;
};

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);
const song = (id: string, more: Partial<UnifiedItem> = {}): UnifiedItem => ({
  id: `yt:${id}`, type: 'track', title: id, artist: 'Testband', durationSec: 200, source: 'yt', isLive: false, isExplicit: false, ...more,
});
const artist = (id: string, name: string): UnifiedItem => song(id, { id, type: 'artist', title: name, artist: '', source: id.split(':')[0] as UnifiedItem['source'] });
const until = async (done: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 200; i++) if (await done()) return;
    else await new Promise((r) => setTimeout(r, 10));
  assert.fail('Zeitüberschreitung im Test');
};
const tick = () => new Promise((r) => setTimeout(r, 60));
const now = new Date();

// ── 1 Reine Logik ────────────────────────────────────
{
  assert.deepEqual([0, 5, 11, 18, 23].map(greeting), ['Gute Nacht', 'Guten Morgen', 'Guten Tag', 'Guten Abend', 'Guten Abend']);
  const all = HOME_SECTIONS.map((s) => s.id);
  assert.deepEqual(parseLayout(null), { order: all, hidden: [] });
  assert.deepEqual(parseLayout('kaputt').order, all);
  const custom = parseLayout(JSON.stringify({ order: ['stations', 'alt', 'recent', 'stations'], hidden: ['upcoming', 'alt'] }));
  assert.deepEqual(custom.order.slice(0, 2), ['stations', 'recent']);
  assert.deepEqual([custom.order.length, custom.hidden], [all.length, ['upcoming']]);
  assert.equal(isoDay(new Date(2026, 11, 31), 1), '2027-01-01');
  assert.equal(shortDate('2027-03-05'), '5. März');
  const dec15 = new Date(2026, 11, 15, 23, 30);
  assert.deepEqual(['2026-12-15', '2026-12-16', '2026-12-20', '2027-04-01'].map((d) => countdown(d, dec15)), ['heute', 'morgen', 'in 5 Tagen', 'in 107 Tagen'], 'auch über die Sommerzeit');
  assert.deepEqual(
    artistTaste([{ item: song('a', { artist: 'Nena' }), plays: 4 }, { item: song('b', { artist: 'Einmal' }), plays: 1 }], [song('c', { artist: 'Ed Sheeran, Beyoncé' })], [song('d', { artist: 'ed sheeran' }), song('e', { artist: '' })]),
    [{ name: 'Nena', weight: 4 }, { name: 'Ed Sheeran', weight: 4 }],
  );
  const release = (title: string, days: number, more: Partial<Release> = {}): Release => ({
    item: song(title, { type: 'album', title }), date: isoDay(now, days), kind: 'Album', followed: true, because: 'X', weight: 1, ...more,
  });
  const titles = (section: 'artistReleases' | 'newReleases' | 'upcoming', list: Release[]) => releasesFor(section, list, now).map((r) => r.item.title);
  const list = [release('Alt', -60), release('Play (Deluxe)', -3), release('Play', -3), release('Heute', 0), release('Morgen', 1), release('Fern', 90), release('Play', -3, { kind: 'Single' })];
  assert.deepEqual(titles('artistReleases', list), ['Heute', 'Play', 'Play']);
  assert.deepEqual(titles('upcoming', [...list, release('Morgen', 1, { kind: 'EP' })]), ['Morgen', 'Fern']);
  const cover = release('Morgen', 1);
  cover.item.artworkUrl = 'https://bild';
  assert.equal(releasesFor('upcoming', [...list, cover], now)[0].item.artworkUrl, 'https://bild', 'Cover aus der anderen Quelle');
  const others = [release('Schwach', -1, { followed: false }), release('Stark', -20, { followed: false, weight: 9 }), release('Zu alt', -30, { followed: false })];
  assert.deepEqual(titles('newReleases', [...list, ...others]), ['Stark', 'Schwach']);
  ok('Begrüßung, Reihenfolge, Geschmack, Neuerscheinungen, Countdown');
}

await getDb();
AudioPlayerService.setup();
getProvider('yt')!.streamAttempts = (item: UnifiedItem) => [
  { key: 'yt-direct:TEST', resolve: async () => ({ url: `https://test/${item.title}`, source: 'yt', via: 'Test', isLocal: true, expiresAt: Date.now() + 60_000 }) },
];
globalThis.fetch = (async () => {
  throw new Error('kein Netz im Test');
}) as typeof fetch;

// ── 2 Lieblingskünstler ──────────────────────────────
{
  const nena = artist('yt:artist:1', 'Nena');
  await toggleFollow(nena);
  assert.equal(followedAs(nena).length, 1);
  assert.equal(followedAs(artist('deezer:artist:5', 'NENA')).length, 1, 'derselbe Künstler aus anderer Quelle');
  assert.equal(followedAs(artist('yt:artist:2', 'Nena')).length, 0, 'zweiter YouTube-Künstler gleichen Namens');
  const before = followStore.get()![0].addedAt;
  const { show } = toast;
  let action: { onPress: () => void } | undefined;
  toast.show = (_t, _d, a) => void (action = a);
  await toggleFollow(artist('deezer:artist:5', 'Nena'));
  assert.equal(followStore.get()!.length, 0);
  await action!.onPress();
  toast.show = show;
  assert.deepEqual(followStore.get()!.map((a) => [a.item.id, a.addedAt]), [['yt:artist:1', before]], 'Rückgängig stellt genau das wieder her');

  const backup = JSON.stringify({ app: 'HomeBeat', backupVersion: 1, ...(await exportLibrary()) });
  await toggleFollow(nena);
  assert.equal((await restoreBackup(parseBackup(backup))).artists, 1);
  assert.equal((await restoreBackup(parseBackup(backup))).artists, 0, 'schon da');
  assert.equal(followStore.get()!.length, 1);
  assert.deepEqual(parseBackup(JSON.stringify({ ...JSON.parse(backup), artists: undefined })).artists, [], 'ältere Sicherung');
  assert.deepEqual(parseBackup(JSON.stringify({ ...JSON.parse(backup), artists: [{ id: 'boese:1', name: 'X' }, { id: 'yt:1' }] })).artists, []);

  const file = { tracks: [], artists: [{ name: 'Die Ärzte', uri: 'spotify:artist:1' }, { name: 'Die Ärzte' }, { uri: 'x' }] };
  const result = parseImportFiles([{ name: 'YourLibrary.json', bytes: new TextEncoder().encode(JSON.stringify(file)) }]);
  assert.deepEqual(result.artists.map((a) => [a.id, a.title, a.type]), [['import:artist:die arzte', 'Die Ärzte', 'artist']]);
  ok('Folgen, Entfolgen, Rückgängig, Sicherung, Spotify-Export');
}

// ── 3 Kürzlich gehört ────────────────────────────────
{
  const album = song('album', { type: 'album', title: 'Album' });
  const own = await createPlaylist('Meine', '🎶', []);
  const wait = () => new Promise((r) => setTimeout(r, 3));
  await recordPlay(song('einzeln'));
  await wait();
  await recordPlay(song('a1'), album);
  await wait();
  await recordPlay(song('p1'), ownPlaylistItem(own.id, 'Alter Name'));
  await wait();
  await recordPlay(song('a2'), album);
  const recent = async () => (await getRecentItems()).map((i) => i.title);
  assert.deepEqual(await recent(), ['Album', 'Meine', 'einzeln'], 'Songs eines Albums erscheinen als Album');
  await wait();
  await recordPlay(song('a1'));
  assert.deepEqual(await recent(), ['a1', 'Album', 'Meine', 'einzeln'], 'einzeln gespielt → wieder als Song');
  await deletePlaylist(own.id);
  assert.deepEqual(await recent(), ['a1', 'Album', 'einzeln'], 'gelöschte Playlist verschwindet');

  // Entfernen (Lang-Drück-Menü): nur aus der Liste, Verlauf bleibt; nach erneutem Hören wieder da.
  const entries = async () => (await loadHome()).find((s) => s.id === 'recent')?.entries ?? [];
  const removeRecent = async (title: string) => (await entries()).find((e) => e.item.title === title)!.remove!.run();
  assert.equal((await entries())[0].remove?.section, 'Kürzlich gehört');
  await removeRecent('a1');
  await removeRecent('Album');
  assert.deepEqual(await recent(), ['einzeln']);
  const db = await getDb();
  assert.equal((await db.getFirstAsync<{ play_count: number }>("SELECT play_count FROM history WHERE track_id = 'yt:a1'"))?.play_count, 2, 'Verlauf bleibt');
  await wait();
  await recordPlay(song('a1'));
  await wait();
  await recordPlay(song('a2'), album);
  assert.deepEqual(await recent(), ['Album', 'a1', 'einzeln'], 'nach erneutem Hören wieder da');
  await removeRecent('einzeln');
  assert.deepEqual(await recent(), ['Album', 'a1']);
  ok('Kürzlich gehört: Alben und Playlists zusammengefasst, Einträge entfernen');
}

// ── 4 Weiterhören ────────────────────────────────────
{
  const book = song('buch', { type: 'audiobook', title: 'Buch' });
  const part = (i: number) => song(`buch/${i}`, { type: 'audiobook', title: `Kapitel ${i}`, durationSec: 1000 });
  await AudioPlayerService.playItems([part(1), part(2)], 0, undefined, book);
  Object.assign(player, { position: 400, duration: 1000 });
  emit('IsPlayingChanged');
  await until(async () => (await getPosition('yt:buch/1')) === 400);
  const entry = (await loadHome()).find((s) => s.id === 'continue')!.entries[0];
  assert.deepEqual([entry.item.title, entry.sub, entry.progress], ['Kapitel 1', 'Buch', 0.4]);

  player.seeks = [];
  await AudioPlayerService.playItems([part(1)]);
  assert.deepEqual(player.seeks, [400], 'geht an der Stelle weiter');
  player.seeks = [];
  await AudioPlayerService.playItems([part(1)], 0, 20);
  assert.deepEqual(player.seeks, [20], 'eine Zeitmarke hat Vorrang');

  player.position = 980;
  emit('IsPlayingChanged');
  await until(async () => (await getPosition('yt:buch/1')) === undefined);
  privateSession.set(true);
  player.position = 300;
  emit('IsPlayingChanged');
  await tick();
  assert.equal(await getPosition('yt:buch/1'), undefined, 'private Sitzung merkt nichts');
  privateSession.set(false);

  // Entfernen: beim Hörbuch alle Kapitel; die geladene, pausierte Folge kommt erst nach erneutem Abspielen zurück.
  const folge = song('folge', { type: 'podcast_episode', title: 'Folge', durationSec: 1000 });
  await upsertTrack(folge);
  await upsertTrack(part(2));
  await savePosition('yt:folge', 100, 1000);
  await savePosition('yt:buch/2', 100, 1000, book);
  await savePosition('yt:buch/1', 200, 1000, book);
  await savePosition('yt:buch/1', 300, 1000); // ohne Zugehörigkeit (aus „Weiterhören“ im Auto gestartet)
  const started = async () => (await loadHome()).find((s) => s.id === 'continue')?.entries ?? [];
  assert.deepEqual((await started()).map((e) => [e.item.title, e.sub]), [['Kapitel 1', 'Buch'], ['Folge', 'Testband']], 'bleibt beim Hörbuch');
  player.playing = false;
  assert.equal((await started())[0].remove?.section, 'Weiterhören');
  await (await started())[0].remove!.run();
  assert.deepEqual((await started()).map((e) => e.item.title), ['Folge'], 'kein anderes Kapitel rückt nach');
  player.position = 500;
  emit('IsPlayingChanged');
  await tick();
  assert.equal(await getPosition('yt:buch/1'), undefined, 'pausiert: nicht gleich wieder da');
  player.playing = true;
  emit('IsPlayingChanged');
  await until(async () => (await getPosition('yt:buch/1')) === 500);
  player.playing = false;
  for (const e of await started()) await e.remove!.run();
  assert.equal((await loadHome()).some((s) => s.id === 'continue'), false, 'leerer Abschnitt verschwindet');

  await savePosition('yt:buch/1', 50, 1000, book);
  await replaceTrack('yt:buch/1', part(3));
  await clearHistory();
  assert.equal((await loadHome()).length, 0, '„Verlauf löschen“ leert Kürzlich gehört und Weiterhören');
  Object.assign(player, { position: 0, duration: 0 });
  ok('Weiterhören: merken, fortsetzen, zu Ende, private Sitzung');
}

// ── 5 Autoplay ───────────────────────────────────────
{
  const yt = getProvider('yt')!;
  let asked: string[] = [];
  yt.getRadio = async (s) => {
    asked.push(s.title);
    return ['ähnlich1', 'x', 'ähnlich2'].map((t) => song(t));
  };
  const queue = () => playerStore.get().queue.map((e) => (e.auto ? `+${e.item.title}` : e.item.title));
  await AudioPlayerService.playItems([song('x'), song('y')]);
  await tick();
  assert.deepEqual([queue(), asked], [['x', 'y'], []], 'erst beim letzten Song');
  player.active = 1;
  emit('MediaItemTransition', { item: player.queue[1], reason: 'auto' });
  await until(() => playerStore.get().queue.length === 4);
  assert.deepEqual([queue(), asked], [['x', 'y', '+ähnlich1', '+ähnlich2'], ['y']], 'ohne schon Gespieltes');
  await until(() => player.queue.some((q) => q.mediaId === playerStore.get().queue[2].uid) || player.queue.length > 1);

  await playbackSettings.set({ autoplay: false });
  assert.deepEqual(queue(), ['x', 'y']);
  await until(() => player.queue.length === player.active + 1);
  await playbackSettings.set({ autoplay: true });
  await until(() => playerStore.get().queue.length === 4);
  AudioPlayerService.addToQueue([song('z')]);
  assert.deepEqual(queue(), ['x', 'y', 'z'], 'Hinzugefügtes kommt vor den ähnlichen');
  await until(() => player.queue.length === player.active + 2);

  // Song endet, bevor die Suche fertig ist → danach gleich weiter.
  let answer: (songs: UnifiedItem[]) => void = () => undefined;
  yt.getRadio = () => new Promise((r) => (answer = r));
  await AudioPlayerService.playItems([song('kurz')]);
  await tick();
  player.state = 'Ended';
  emit('PlaybackStateChanged', { state: 'Ended' });
  answer([song('danach')]);
  await until(() => playerStore.get().index === 1 && !playerStore.get().loading);
  player.state = 'Ready';

  asked = [];
  yt.getRadio = async (s) => (asked.push(s.title), [song('nie')]);
  await AudioPlayerService.playItems([song('folge', { type: 'podcast_episode' })]);
  await tick();
  yt.streamAttempts = () => [{ key: 'yt-direct:TEST', resolve: async () => Promise.reject(new Error('gesperrt')) }];
  yt.search = async () => [];
  await AudioPlayerService.playItems([song('defekt')]);
  await tick();
  assert.ok(playerStore.get().error);
  assert.deepEqual(asked, [], 'nie nach Podcasts oder nach einem Fehler');
  ok('Autoplay: ähnliche Songs am Ende, abschaltbar, nie nach Fehlern');
}

// ── 6 Empfehlungen ───────────────────────────────────
{
  const day = (d: number) => isoDay(now, d);
  const requests: string[] = [];
  const names = ['Nena', 'Gern Gehört', 'Ähnlich'];
  globalThis.fetch = (async (input: string) => {
    const url = new URL(input);
    requests.push(url.hostname + url.pathname);
    if (url.hostname === 'musicbrainz.org') {
      const group = (title: string, date: string, who: string) => ({ id: title, title, 'primary-type': 'Album', 'first-release-date': date, 'artist-credit': [{ artist: { name: who } }] });
      assert.match(url.searchParams.get('query')!, /artist:"Nena" OR artist:"Gern Gehört"/);
      return Response.json({ 'release-groups': [group('Bald', day(5), 'Nena'), group('Nur Jahr', String(now.getFullYear() + 1), 'Nena'), group('Parodie', day(5), 'Zippy Kid')] });
    }
    const id = Number(/artist\/(\d+)/.exec(url.pathname)?.[1]);
    if (url.pathname === '/search/artist') return Response.json({ data: names.flatMap((name, i) => (name === url.searchParams.get('q') ? [{ id: i + 1, name, picture_xl: `https://bild/${i + 1}` }] : [])) });
    if (url.pathname === '/genre') return Response.json({ data: [{ id: 132, name: 'Pop' }] });
    if (url.pathname.endsWith('/related')) return Response.json({ data: [{ id: 3, name: 'Ähnlich' }, { id: 1, name: 'Nena' }] });
    if (url.pathname.endsWith('/albums')) return Response.json({ data: [{ id: id * 10, title: `Neu ${id}`, release_date: day(-2), record_type: 'single', genre_id: 132 }, { id: id * 10 + 1, title: 'Alt', release_date: day(-900), genre_id: 132 }] });
    if (url.pathname.endsWith('/top')) return Response.json({ data: Array.from({ length: 6 }, (_, i) => ({ id: id * 100 + i, title: `Hit ${id}-${i}`, duration: 200, artist: { name: names[id - 1] } })) });
    return new Response('', { status: 404 });
  }) as typeof fetch;
  getProvider('yt')!.getRadio = async () => [song('Vorschlag'), song('gg0', { artist: 'Gern Gehört' })];
  for (let i = 0; i < 4; i++) await recordPlay(song(`gg${i}`, { artist: 'Gern Gehört' }));

  assert.equal(await RecommendationService.refresh(), true);
  const section = async (id: string) => (await loadHome()).find((s) => s.id === id)?.entries.map((e) => [e.item.title, e.sub]);
  assert.deepEqual(await section('artistReleases'), [['Neu 1', `Single • ${shortDate(day(-2))} • Nena`]]);
  assert.deepEqual((await section('newReleases'))?.map((e) => e[0]), ['Neu 2', 'Neu 3']);
  assert.match((await section('newReleases'))![1][1], /^Ähnlich • Weil du (Nena|Gern Gehört) hörst$/);
  assert.deepEqual(await section('upcoming'), [['Bald', `${shortDate(day(5))} • in 5 Tagen • Nena`]], 'nur mit genauem Tag und richtigem Künstler');
  assert.deepEqual(await section('recommended'), [['Mix: Pop', '18 Songs'], ['Vorschlag', 'Testband']], 'ohne schon Gehörtes; Mix erst ab zehn Songs');
  assert.equal((await loadHomeList('mix', 'Pop')).length, 18);
  assert.equal(followStore.get()![0].item.artworkUrl, 'https://bild/1', 'fehlendes Bild ergänzt');

  requests.length = 0;
  assert.equal(await RecommendationService.refresh(), false);
  assert.equal(requests.length, 0, '12 Stunden aus dem Zwischenspeicher');
  globalThis.fetch = (async () => {
    throw new Error('offline');
  }) as typeof fetch;
  await assert.rejects(RecommendationService.refresh(true), /offline/);
  assert.ok(await section('artistReleases'), 'ohne Netz bleibt der alte Stand');

  await setHomeLayout({ order: ['recommended', 'recent'], hidden: ['artistReleases'] });
  assert.deepEqual((await loadHome()).map((s) => s.id), ['recommended', 'recent', 'newReleases', 'upcoming']);

  await RecommendationService.reset();
  assert.deepEqual((await loadHome()).map((s) => s.id), ['recent'], 'zurückgesetzt, der Verlauf bleibt');
  const { getPlayedSongs } = await import('../src/database/libraryRepo.ts');
  assert.equal((await getPlayedSongs()).length, 0);
  await recordPlay(song('gg0', { artist: 'Gern Gehört' }));
  assert.deepEqual((await getPlayedSongs()).map((p) => p.plays), [1], 'zählt ab jetzt neu');
  ok('Empfehlungen: Neues, Angekündigtes, Mixe, Zwischenspeicher, Zurücksetzen');
}

console.log('home: ok');
process.exit(0);
