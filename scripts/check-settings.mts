// Selbsttest für Phase 6 (Einstellungen mit echter Wirkung): `node scripts/check-settings.mts`
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';
import type { UnifiedItem } from '../src/types/UnifiedItem.ts';

const { playbackSettings, volumeFor, smallCover, allowedItems, OFFLINE_MESSAGE } = await import('../src/services/playbackSettings.ts');
const { streamingQuality } = await import('../src/services/streams/quality.ts');
const { fetchWithTimeout } = await import('../src/services/streams/fetchUtils.ts');
const { getInnertube } = await import('../src/providers/youtube/innertube.ts');
const { StreamResolver } = await import('../src/services/StreamResolver.ts');
const { searchAll } = await import('../src/services/AggregatorService.ts');
const { AudioPlayerService } = await import('../src/services/AudioPlayerService.ts');
const { DownloadService, DEFAULT_DOWNLOAD_SETTINGS } = await import('../src/services/DownloadService.ts');
const { playerStore } = await import('../src/services/playerStore.ts');
const { toggleFavoriteItem } = await import('../src/services/favoritesStore.ts');
const { queueDownloads, updateDownload } = await import('../src/database/downloadRepo.ts');
const { exportLibrary } = await import('../src/database/backupRepo.ts');
const { parseBackup, restoreBackup, saveBackup } = await import('../src/services/BackupService.ts');
const { findLocalFile, scanLocalMusic, searchLocalMusic, setLocalSettings } = await import('../src/services/localMusic.ts');
const { getDb } = await import('../src/database/db.ts');
const { getSetting, setSetting } = await import('../src/database/settingsRepo.ts');
const { files, picker } = (await import('expo-file-system')) as unknown as { files: Map<string, Uint8Array>; picker: { saved: { text: string }[] } };
const { setNetwork } = (await import('expo-network')) as unknown as { setNetwork: (s: { type: string }) => void };
const { player } = (await import('@rntp/player')) as unknown as { player: { queue: { url: string }[]; volume: number } };
const { device } = (await import('react-native')) as unknown as { device: { granted: boolean } };
const { music } = (await import('expo')) as unknown as { music: { files: object[] } };

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);
const song = (id: string, more: Partial<UnifiedItem> = {}): UnifiedItem => ({
  id: `yt:${id}`, type: 'track', title: id, artist: 'Testband', durationSec: 200, source: 'yt', isLive: false, isExplicit: false, ...more,
});
const until = async (done: () => boolean) => {
  for (let i = 0; i < 100 && !done(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(done(), 'Zeitüberschreitung im Test');
};

await getDb();
// Kein Test darf ins Netz; `online` zählt, was es versucht.
let online = 0;
globalThis.fetch = (async () => {
  online++;
  throw new Error('kein Netz im Test');
}) as typeof fetch;

// ── 1 Qualität ───────────────────────────────────────
{
  const q = async (type: string) => (setNetwork({ type }), streamingQuality());
  assert.deepEqual([await q('WIFI'), await q('ETHERNET'), await q('CELLULAR'), await q('UNKNOWN')], ['best', 'best', 'normal', 'normal'], 'Auto wie bisher');
  await playbackSettings.set({ wifiQuality: 'high', mobileQuality: 'best' });
  assert.deepEqual([await q('WIFI'), await q('CELLULAR')], ['high', 'best']);
  await playbackSettings.set({ dataSaver: true });
  assert.deepEqual([await q('WIFI'), await q('CELLULAR')], ['high', 'low'], 'Datensparmodus nur über Mobilfunk');
  assert.equal(smallCover('https://lh3.googleusercontent.com/abc=w1200-h1200-l90-rj'), 'https://lh3.googleusercontent.com/abc=w240-h240-l90-rj');
  assert.equal(smallCover('https://cdn-images.dzcdn.net/images/cover/ab12/1000x1000-000000-80-0-0.jpg'), 'https://cdn-images.dzcdn.net/images/cover/ab12/250x250-000000-80-0-0.jpg');
  assert.equal(smallCover('https://example.org/cover.jpg'), 'https://example.org/cover.jpg');
  await playbackSettings.set({ dataSaver: false, wifiQuality: 'auto', mobileQuality: 'auto' });
  setNetwork({ type: 'WIFI' });
  ok('Streaming-Qualität je Netz, Datensparmodus, kleinere Cover');
}

// ── 2 Lautstärke angleichen (auch bei Downloads) ─────
{
  assert.equal(volumeFor(6, 'off'), 1);
  assert.ok(Math.abs(volumeFor(6, 'normal') - 0.501) < 0.001, '6 dB zu laut → halbe Amplitude');
  assert.equal(volumeFor(-4, 'normal'), 1, 'leise Songs werden nicht angehoben');
  assert.ok(volumeFor(6, 'quiet') < volumeFor(6, 'normal') && volumeFor(6, 'normal') < volumeFor(6, 'loud'));
  assert.equal(volumeFor(undefined, 'normal'), 1);

  await queueDownloads([song('geladen')]);
  await updateDownload('yt:geladen', { status: 'done', file_uri: 'file:///geladen.webm', loudness_db: 6 });
  files.set('file:///geladen.webm', new Uint8Array(1));
  AudioPlayerService.setup();
  await AudioPlayerService.playItems([song('geladen')]);
  assert.equal(player.volume, 1);
  await playbackSettings.set({ loudness: 'normal' });
  assert.ok(Math.abs(player.volume - 0.501) < 0.001, 'wirkt sofort auf den laufenden Song');
  await playbackSettings.set({ loudness: 'off' });
  assert.equal(player.volume, 1);
  ok('Lautstärke angleichen: senkt laute Songs, sofort, auch bei Downloads');
}

// ── 3 Anstößige Inhalte ──────────────────────────────
{
  const list = [song('a'), song('b', { isExplicit: true }), song('c', { type: 'album', isExplicit: true })];
  assert.equal(allowedItems(list).length, 3);
  await playbackSettings.set({ hideExplicit: true });
  assert.deepEqual(allowedItems(list).map((i) => i.title), ['a', 'c']);
  await playbackSettings.set({ hideExplicit: false });
  ok('Anstößige Songs ausblenden, Alben bleiben');
}

// ── 4 Lokale Musik ───────────────────────────────────
const file = (folder: string, title: string, sec: number) => ({
  uri: `content://${title}`, title, artist: 'Testband', album: null, artworkUrl: '', durationMs: sec * 1000, trackNo: 0, fileName: `${title}.mp3`, folder,
});
{
  device.granted = true;
  music.files = [file('Music/', 'Lang', 200), file('Music/', 'Kurz', 20), file('WhatsApp/', 'Sprachnotiz', 90)];
  await scanLocalMusic();
  const found = async () => (await searchLocalMusic('testband')).map((t) => t.title).sort();
  assert.deepEqual(await found(), ['Lang', 'Sprachnotiz'], 'Standard: ab 30 Sekunden');
  await setLocalSettings({ minSec: 0 });
  assert.deepEqual(await found(), ['Kurz', 'Lang', 'Sprachnotiz']);
  await setLocalSettings({ minSec: 120 });
  assert.deepEqual(await found(), ['Lang']);
  await setLocalSettings({ minSec: 30, excluded: ['WhatsApp/'] });
  assert.deepEqual(await found(), ['Lang']);
  const note = { ...song('x'), id: 'local:WhatsApp/Sprachnotiz.mp3', source: 'local' as const, title: 'Sprachnotiz' };
  assert.equal((await findLocalFile(note))?.title, 'Sprachnotiz', 'die Datei selbst (Playlist) spielt weiter');
  assert.equal(await findLocalFile(song('Sprachnotiz', { durationSec: 90 })), undefined, 'ersetzt aber keinen Stream');
  await scanLocalMusic();
  assert.deepEqual(await found(), ['Lang'], 'gilt auch nach dem nächsten Einlesen');
  await setLocalSettings({ enabled: false });
  assert.deepEqual(await found(), []);
  await setLocalSettings({ enabled: true });
  assert.deepEqual(await found(), ['Lang']);
  ok('Lokale Musik: an/aus, Mindestlänge, Ordner ausschließen');
}

// ── 5 Offline-Modus ──────────────────────────────────
{
  await DownloadService.init();
  const artwork = 'https://example.org/c.jpg';
  await playbackSettings.set({ offlineMode: true });
  online = 0;
  await assert.rejects(fetchWithTimeout('https://example.org'), { message: OFFLINE_MESSAGE });
  await assert.rejects(getInnertube(), { message: OFFLINE_MESSAGE });
  const { ranked } = await searchAll('testband', { signal: new AbortController().signal, onUpdate: () => undefined });
  assert.deepEqual([ranked.topHit, ...ranked.items].flatMap((i) => i?.title ?? []).sort(), ['Lang', 'geladen'], 'Suche: Downloads und Dateien');

  await AudioPlayerService.playItems([song('fehlt1'), song('geladen', { artworkUrl: artwork }), song('fehlt2'), song('Lang')], 1);
  assert.deepEqual(playerStore.get().queue.map((e) => e.item.title), ['geladen', 'Lang'], 'nicht gespeicherte Songs fehlen in der Warteschlange');
  assert.equal((player.queue[0] as { artworkUrl?: string }).artworkUrl, undefined, 'kein Cover aus dem Netz in der Benachrichtigung');
  await until(() => player.queue.length === 2);

  await AudioPlayerService.playItems([song('fehlt1'), song('geladen')], 0);
  assert.match(playerStore.get().error ?? '', /Offline-Modus/, 'angetippter Song fehlt → klare Meldung statt Überspringen');
  assert.equal(playerStore.get().index, 0);

  await DownloadService.add([song('neu')]);
  assert.equal(DownloadService.block(), 'offlineMode');
  assert.equal(DownloadService.infoFor('yt:neu')?.status, 'queued');
  assert.equal(online, 0, 'keine einzige Abfrage im Netz');
  await DownloadService.remove(['yt:neu']);
  await playbackSettings.set({ offlineMode: false });
  assert.equal(DownloadService.block(), null);
  ok('Offline-Modus: Suche, Wiedergabe und Downloads ohne Netz');
}

// ── 6 Favoriten automatisch offline ──────────────────
{
  StreamResolver.resolve = () => new Promise(() => undefined); // Downloads nicht wirklich laden
  await toggleFavoriteItem(song('früher gemerkt'));
  assert.equal(DownloadService.infoFor('yt:früher gemerkt'), undefined, 'aus = nichts passiert');
  await DownloadService.setSettings({ ...DEFAULT_DOWNLOAD_SETTINGS, favorites: true });
  assert.ok(DownloadService.infoFor('yt:früher gemerkt'), 'beim Einschalten: vorhandene Favoriten');
  await toggleFavoriteItem(song('neu gemerkt'));
  await toggleFavoriteItem(song('Album', { id: 'yt:album:1', type: 'album' }));
  await until(() => !!DownloadService.infoFor('yt:neu gemerkt'));
  assert.equal(DownloadService.infoFor('yt:album:1'), undefined, 'nur Songs');
  await toggleFavoriteItem(song('neu gemerkt'));
  assert.ok(DownloadService.infoFor('yt:neu gemerkt'), 'Herz weg → Download bleibt');
  ok('Favoriten automatisch offline speichern');
}

// ── 7 Sicherung ──────────────────────────────────────
{
  await playbackSettings.set({ loudness: 'quiet', wifiQuality: 'low' });
  const json = JSON.stringify({ app: 'HomeBeat', backupVersion: 1, ...(await exportLibrary()) });
  await playbackSettings.set({ loudness: 'off', wifiQuality: 'auto' });
  await DownloadService.setSettings(DEFAULT_DOWNLOAD_SETTINGS);
  await setLocalSettings({ excluded: [] });
  await restoreBackup(parseBackup(json));
  assert.equal(playbackSettings.get().loudness, 'quiet');
  assert.equal(playbackSettings.get().wifiQuality, 'low');
  assert.equal(DownloadService.settings().favorites, true);
  assert.deepEqual((await searchLocalMusic('testband')).map((t) => t.title), ['Lang']);
  ok('Sicherung enthält die Einstellungen, Wiederherstellen wirkt sofort');
}

// ── 8 Design samt Hintergrundbild in der Sicherung ───
{
  const image = { file: 'bild-1.jpg', blur: 20, dim: 60, where: 'all', x: 50, y: 50 };
  const key = 'file:///data/app/files/design/bild-1.jpg';
  const saved = async () => (await saveBackup(), picker.saved.at(-1)!.text);
  const designNow = async () => JSON.parse((await getSetting('design'))!);
  await setSetting('design', JSON.stringify({ accent: '#2563eb', image }));
  files.set(key, new TextEncoder().encode('Foto'));
  const withImage = await saved();
  files.set(key, new Uint8Array(4 * 1024 * 1024));
  const tooBig = await saved();
  assert.ok(tooBig.length < 1024 * 1024, 'großes Bild bleibt draußen');

  files.delete(key);
  await setSetting('design', '{}');
  await restoreBackup(parseBackup(withImage));
  assert.equal(new TextDecoder().decode(files.get(key)), 'Foto');
  assert.deepEqual([(await designNow()).accent, (await designNow()).image], ['#2563eb', image]);
  files.delete(key);
  await restoreBackup(parseBackup(tooBig));
  assert.deepEqual([(await designNow()).accent, (await designNow()).image], ['#2563eb', null]);
  ok('Sicherung enthält das Design, ein kleines Hintergrundbild kommt mit, ein großes fällt weg');
}

console.log(`Alle ${n} Tests für die Einstellungen bestanden.`);
process.exit(0);
