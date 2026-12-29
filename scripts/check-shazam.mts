// Selbsttest für die Songerkennung (Plan v9.2), ohne Netz und ohne Mikrofon: `node scripts/check-shazam.mts`
import assert from 'node:assert/strict';

import './ts-hooks.mjs';
import './native-stubs.mts';

// Nachgebautes Mikrofon: liefert Töne in 100-ms-Stücken mit 48 kHz, so schnell der Test will.
type Listener = (b: { data: ArrayBuffer; sampleRate: number; channels: number }) => void;
const mic = { listener: null as Listener | null, started: 0, stopped: 0, released: 0 };
const { audio } = (await import('expo')) as unknown as { audio: { module: unknown } };
audio.module = {
  AudioStream: class {
    addListener(_: string, l: Listener) {
      mic.listener = l;
      return { remove: () => (mic.listener = null) };
    }
    async start() {
      mic.started++;
    }
    stop() {
      mic.stopped++;
    }
    release() {
      mic.released++;
    }
  },
  getRecordingPermissionsAsync: async () => ({ granted: true, canAskAgain: true }),
  requestRecordingPermissionsAsync: async () => ({ granted: true, canAskAgain: true }),
  setAudioModeAsync: async () => undefined,
};

const { SignatureGenerator, Resampler, crc32, encodeSignature, toBase64, SAMPLE_RATE } = await import('../src/providers/shazam/signature.ts');
const { parseAnswer, requestUrl } = await import('../src/providers/shazam/query.ts');
const { shazamClient } = await import('../src/providers/shazam/client.ts');
const { recognizeSong, songRecognitionAvailable, CHECKPOINTS_MS } = await import('../src/providers/shazam/index.ts');
const { parseRemoteConfig } = await import('../src/config/remote.ts');
const { getDb } = await import('../src/database/db.ts');
const { addRecognized, listRecognized, clearRecognized, purgeRecognized, setKeepDays, getKeepDays, RECENT_MS, KEEP_KEY } = await import('../src/database/recognizedRepo.ts');
const { getLibraryCounts } = await import('../src/database/libraryRepo.ts');
const { exportLibrary, importLibrary } = await import('../src/database/backupRepo.ts');
const { rememberRecognized, recognizedItem } = await import('../src/services/recognition.ts');
const { privateSession } = await import('../src/services/privacy.ts');

let n = 0;
const ok = (msg: string) => console.log(`✓ ${++n} ${msg}`);

/** Wechselnde Töne (alle 250 ms andere Frequenzen), damit es Spitzen in allen Bändern gibt. */
function melody(seconds: number, rate: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  const notes = [330, 440, 700, 990, 1300, 1800, 2400, 3100, 4000, 5000];
  for (let i = 0; i < out.length; i++) {
    const step = Math.floor(i / (rate / 4));
    const a = notes[step % notes.length];
    const b = notes[(step * 3 + 5) % notes.length];
    out[i] = 0.3 * Math.sin((2 * Math.PI * a * i) / rate) + 0.2 * Math.sin((2 * Math.PI * b * i) / rate);
  }
  return out;
}

/** Liest einen Fingerabdruck zurück: Kopf, Prüfsumme, Bänder mit ihren Spitzen. */
function decode(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(view.getUint32(0, true), 0xcafe2580, 'Kennung');
  assert.equal(view.getUint32(4, true), crc32(bytes.subarray(8)), 'Prüfsumme');
  assert.equal(view.getUint32(8, true), bytes.length - 48, 'Länge im Kopf');
  assert.equal(view.getUint32(12, true), 0x94119c00);
  assert.equal(view.getUint32(28, true) >>> 27, 3, '16 kHz');
  assert.equal(view.getUint32(48, true), 0x40000000);
  assert.equal(view.getUint32(52, true), bytes.length - 48);
  const bands: { pass: number; magnitude: number; bin: number }[][] = [[], [], [], []];
  for (let offset = 56; offset < bytes.length; ) {
    const band = view.getUint32(offset, true) - 0x60030040;
    const size = view.getUint32(offset + 4, true);
    assert.ok(band >= 0 && band < 4, 'bekanntes Band');
    let pass = 0;
    for (let p = offset + 8; p < offset + 8 + size; ) {
      if (bytes[p] === 0xff) {
        pass = view.getUint32(p + 1, true);
        p += 5;
        continue;
      }
      pass += bytes[p];
      bands[band].push({ pass, magnitude: view.getUint16(p + 1, true), bin: view.getUint16(p + 3, true) });
      p += 5;
    }
    offset += 8 + Math.ceil(size / 4) * 4;
  }
  return bands;
}

await getDb();

// ── 1 Grundbausteine ────────────────────────────────────
{
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926, 'CRC-32 wie zlib');
  assert.equal(toBase64(Uint8Array.of(0, 255, 16)), 'AP8Q');
  // 1 kHz bei 48 kHz → nach dem Umrechnen 16 kHz: gleiche Frequenz (Nulldurchgänge), Länge ein Drittel.
  const rs = new Resampler(48000);
  const input = Float32Array.from({ length: 48000 }, (_, i) => Math.sin((2 * Math.PI * 1000 * i) / 48000));
  const parts = [0, 1, 2, 3].map((k) => rs.process(input.subarray(k * 12000, (k + 1) * 12000), 32767));
  const out = Float32Array.from(parts.flatMap((p) => [...p]));
  assert.ok(Math.abs(out.length - SAMPLE_RATE) < 80, `Länge ${out.length}`);
  let crossings = 0;
  for (let i = 100; i < out.length; i++) if (out[i - 1] < 0 !== out[i] < 0) crossings++;
  assert.ok(Math.abs(crossings - 2 * 1000 * ((out.length - 100) / SAMPLE_RATE)) < 6, `Nulldurchgänge ${crossings}`);
  // Ein hoher Ton (12 kHz) wird vor dem Umrechnen weggefiltert statt als falscher tiefer Ton zu erscheinen.
  const high = new Resampler(48000).process(Float32Array.from({ length: 48000 }, (_, i) => Math.sin((2 * Math.PI * 12000 * i) / 48000)), 32767);
  assert.ok(Math.max(...high.slice(200).map(Math.abs)) < 1500, 'Tiefpass vor dem Umrechnen');
  ok('Prüfsumme, Base64, Umrechnen auf 16 kHz');
}

// ── 2 Fingerabdruck ─────────────────────────────────────
{
  const gen = new SignatureGenerator();
  const rs = new Resampler(44100);
  const tone = melody(6, 44100);
  for (let i = 0; i < tone.length; i += 4410) gen.add(rs.process(tone.subarray(i, i + 4410), 32767));
  assert.ok(gen.bands.every((b) => b.length > 0), `Spitzen in allen Bändern: ${gen.bands.map((b) => b.length)}`);
  assert.ok(Math.abs(gen.durationMs - 6000) < 20);
  const bands = decode(gen.signature());
  assert.deepEqual(bands, gen.bands, 'Spitzen kommen unverändert zurück');
  assert.ok(gen.bands.flat().every((p) => p.magnitude > 0 && p.magnitude < 65536 && p.bin > 0 && p.bin < 65536));
  // Großer Abstand zwischen zwei Spitzen (≥ 255 Schritte) wird mit 0xff und voller Nummer geschrieben.
  const far = decode(encodeSignature([[{ pass: 10, magnitude: 7000, bin: 3000 }, { pass: 400, magnitude: 7100, bin: 3010 }], [], [], []], 16000));
  assert.deepEqual(far[0].map((p) => p.pass), [10, 400]);
  // Stille ergibt keine Spitzen, aber einen gültigen Kopf.
  const silent = new SignatureGenerator();
  silent.add(new Float32Array(SAMPLE_RATE * 3));
  assert.deepEqual(decode(silent.signature()).map((b) => b.length), [0, 0, 0, 0]);
  ok('Fingerabdruck: Kopf, Bänder, Spitzen, Stille');
}

// ── 3 Antwort, Adresse, Fern-Konfiguration ──────────────
{
  const answer = {
    track: {
      key: '1',
      title: 'Song ',
      subtitle: 'Band',
      isrc: 'DEX123',
      images: { coverart: 'https://c/1.jpg', coverarthq: 'https://c/hq.jpg' },
      sections: [{ type: 'SONG', metadata: [{ title: 'Album', text: 'Platte' }, { title: 'Label', text: 'X' }] }],
    },
  };
  assert.deepEqual(parseAnswer(answer), { title: 'Song', artist: 'Band', album: 'Platte', artworkUrl: 'https://c/hq.jpg', isrc: 'DEX123', key: '1' });
  assert.equal(parseAnswer({ matches: [], retryms: 3000 }), null, 'kein Treffer');
  assert.equal(parseAnswer({ track: { title: 'Nur Titel' } }), null);

  const remote = parseRemoteConfig({
    schemaVersion: 1,
    shazam: { enabled: false, endpoint: 'https://neu.example/{language}/{country}/{tag}/{installation}', userAgent: 'Test/1', language: 'EN', country: 'at', timeoutMs: 5 },
  }).shazam!;
  assert.deepEqual(remote, { enabled: false, endpoint: 'https://neu.example/{language}/{country}/{tag}/{installation}', userAgent: 'Test/1', language: undefined, country: undefined, timeoutMs: undefined }, 'ungültige Werte fallen weg');
  const client = shazamClient(remote);
  assert.equal(client.enabled, false);
  assert.equal(requestUrl(client, 'T', 'I'), 'https://neu.example/de/DE/T/I');
  assert.equal(parseRemoteConfig({ schemaVersion: 1, shazam: { endpoint: 'http://unsicher/' } }).shazam!.endpoint, undefined, 'nur https');
  assert.match(requestUrl(shazamClient({}), 'T', 'I'), /^https:\/\/amp\.shazam\.com\/discovery\/v5\/de\/DE\/android\/-\/tag\/T\/I\?/);
  assert.equal(songRecognitionAvailable(), true, 'Mikrofon vorhanden, nicht abgeschaltet');
  ok('Antwort lesen, Adresse und Fern-Konfiguration');
}

// ── 4 Ablauf mit Mikrofon ───────────────────────────────
/** Spielt `seconds` Ton ins Mikrofon, solange es läuft. */
async function feed(seconds: number) {
  const tone = melody(seconds, 48000);
  const pcm = Int16Array.from(tone, (v) => Math.round(v * 32767));
  for (let i = 0; i < 100 && !mic.listener; i++) await new Promise((r) => setTimeout(r, 5));
  for (let i = 0; i < pcm.length && mic.listener; i += 4800) {
    mic.listener({ data: pcm.slice(i, i + 4800).buffer, sampleRate: 48000, channels: 1 });
    await new Promise((r) => setTimeout(r, 1));
  }
}
const requests: { seconds: number; body: { signature: { uri: string; samplems: number }; timezone: string; geolocation?: unknown } }[] = [];
let answerAt = Infinity;
let fail = false;
globalThis.fetch = (async (_url: string, init: RequestInit) => {
  const body = JSON.parse(String(init.body));
  requests.push({ seconds: body.signature.samplems / 1000, body });
  if (fail) return new Response('', { status: 503 });
  return Response.json(requests.length >= answerAt ? { track: { title: 'Treffer', subtitle: 'Band' } } : { matches: [] });
}) as typeof fetch;

{
  answerAt = 2;
  const run = recognizeSong(new AbortController().signal);
  await feed(13);
  const result = await run;
  assert.deepEqual(result, { kind: 'match', song: { title: 'Treffer', artist: 'Band', album: undefined, artworkUrl: undefined, isrc: undefined, key: undefined } });
  assert.deepEqual(requests.map((r) => Math.round(r.seconds)), [4, 8], 'früh fragen, mit mehr Ton wiederholen, beim Treffer aufhören');
  assert.match(requests[0].body.signature.uri, /^data:audio\/vnd\.shazam\.sig;base64,gCX\+y/);
  assert.equal(requests[0].body.geolocation, undefined, 'kein Standort');
  assert.equal(mic.listener, null, 'Mikrofon wieder aus');
  assert.deepEqual([mic.stopped, mic.released], [1, 1]);

  requests.length = 0;
  answerAt = Infinity;
  const none = recognizeSong(new AbortController().signal);
  await feed(13);
  assert.deepEqual(await none, { kind: 'none' });
  assert.deepEqual(requests.map((r) => Math.round(r.seconds)), CHECKPOINTS_MS.map((ms) => ms / 1000), 'höchstens drei Abfragen');

  fail = true;
  const down = recognizeSong(new AbortController().signal);
  await feed(13);
  assert.equal((await down).kind, 'unavailable', 'Dienst weg');
  fail = false;

  const stop = new AbortController();
  const cancelled = recognizeSong(stop.signal);
  await feed(1);
  stop.abort();
  assert.deepEqual(await cancelled, { kind: 'cancelled' });
  assert.equal(mic.listener, null, 'Abbrechen stoppt das Mikrofon');
  ok('Erkennen: Treffer, kein Treffer, Dienst weg, Abbrechen');
}

// ── 5 Liste „Erkannt“ ───────────────────────────────────
{
  await clearRecognized();
  await rememberRecognized({ title: 'Eins', artist: 'Band' });
  await rememberRecognized({ title: 'Zwei', artist: 'Band' });
  await new Promise((r) => setTimeout(r, 2));
  await rememberRecognized({ title: 'EINS', artist: 'band' });
  assert.deepEqual((await listRecognized()).map((e) => e.title), ['Eins', 'Zwei'], 'derselbe Song rückt nach oben statt doppelt');
  privateSession.set(true);
  await rememberRecognized({ title: 'Geheim', artist: 'Band' });
  privateSession.set(false);
  assert.equal((await listRecognized()).length, 2, 'private Sitzung speichert nichts');
  assert.equal(await addRecognized({ title: 'Zwei', artist: 'Band' }, 1, false), false, 'Wiederherstellen ändert Vorhandenes nicht');
  const item = recognizedItem({ title: 'Eins', artist: 'Band', isrc: 'X' });
  assert.deepEqual([item.id, item.source, item.type, item.isrc], ['import:band|eins', 'import', 'track', 'X'], 'spielt über den Abgleich wie ein importierter Song');
  ok('Liste „Erkannt“, private Sitzung, Abspielen über den Abgleich');
}

// ── 6 „Erkannt“ räumt sich auf (v9.3, Block 3) ───────────────
{
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.now();
  await clearRecognized();
  assert.equal(await getKeepDays(), 30, 'Standard: 30 Tage');
  await addRecognized({ title: 'Heute', artist: 'Band' }, now - 60_000);
  await addRecognized({ title: 'Vorgestern', artist: 'Band' }, now - 2 * DAY);
  await addRecognized({ title: 'Alt', artist: 'Band' }, now - 31 * DAY);
  assert.deepEqual((await listRecognized(500, now - RECENT_MS)).map((e) => e.title), ['Heute'], 'Bibliothek: nur die letzten 24 Stunden');
  assert.equal((await getLibraryCounts()).recognized, 1, 'Zahl in der Bibliothek ebenso');
  const backup = await exportLibrary();
  assert.equal(await purgeRecognized(now), 1, 'nach 30 Tagen gelöscht');
  assert.deepEqual((await listRecognized()).map((e) => e.title), ['Heute', 'Vorgestern'], 'Einstellungen: alle noch gespeicherten');
  await addRecognized({ title: 'Vorgestern', artist: 'Band' }, now + DAY); // morgen erneut erkannt
  await setKeepDays(7);
  assert.equal(await purgeRecognized(now + 7.5 * DAY), 1, 'erneut erkannt: Frist beginnt neu');
  assert.deepEqual((await listRecognized()).map((e) => e.title), ['Vorgestern']);
  await setKeepDays(0);
  assert.equal(await purgeRecognized(now + 999 * DAY), 0, '„Nie“ löscht nichts');
  // Wiederherstellen: Aufbewahrung gehört dazu, Abgelaufenes kommt nicht zurück.
  await clearRecognized();
  assert.equal(backup.settings[KEEP_KEY], undefined);
  const counts = await importLibrary({ ...backup, settings: { ...backup.settings, [KEEP_KEY]: '7' } });
  assert.equal(counts.recognized, 2, 'nur die nicht abgelaufenen');
  assert.equal(await getKeepDays(), 7);
  assert.equal((await exportLibrary()).settings[KEEP_KEY], '7', 'in der Sicherung');
  ok('„Erkannt“: 24 Stunden in der Bibliothek, Aufbewahrung, Aufräumen, Sicherung');
}

console.log(`Alle ${n} Tests für die Songerkennung bestanden.`);
