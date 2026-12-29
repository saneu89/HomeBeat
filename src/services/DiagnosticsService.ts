import Constants from 'expo-constants';

import { isAttemptDisabled } from '@/config/remote';
import { isProviderActive, PROVIDERS } from '@/providers';
import type { MusicProvider } from '@/providers/MusicProvider';
import { songRecognitionDiagnostics, testSongRecognition } from '@/providers/shazam';
import { withoutToken } from '@/utils/redact';

import { dlnaServerLog } from './dlna/DlnaService';
import { startLogLines } from './startLog';
import { playbackErrorLines } from './errorLog';
import { remoteConfig, remoteConfigStatus } from './RemoteConfigService';
import { updateInfo } from './UpdateService';
import { assertStreamReadable, fetchWithTimeout } from './streams/fetchUtils';
import { HOST_UNREACHABLE } from './streams/health';
import { playerHeaders } from './streams/playerHeaders';
import type { ResolvedStream, StreamAttempt } from './streams/types';

/**
 * Diagnose unter „Über HomeBeat“: sucht je Quelle einen bekannten Song und probiert jeden
 * Stream-Weg einzeln (inkl. Prüfabruf ab 2 MB) – ohne StreamResolver, damit jeder Weg ein Ergebnis bekommt.
 */

/** JioSaavn liefert aus DE fast nur indische Musik (siehe CLAUDE.md), Audius eigenen Katalog. */
const TEST_QUERY: Partial<Record<MusicProvider['id'], string>> = {
  jiosaavn: 'Arijit Singh Tum Hi Ho',
  audius: 'lofi',
  archive: 'Grateful Dead',
  librivox: 'Alice Wonderland',
  openverse: 'piano',
  hearthis: 'house',
  fyyd: 'Deutschlandfunk',
  itunes: 'Deutschlandfunk',
  radiobrowser: 'SWR3',
};
const DEFAULT_QUERY = 'Daft Punk Get Lucky';
const ATTEMPT_TIMEOUT_MS = 15_000;

async function runAttempt(attempt: StreamAttempt, isLive: boolean): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
  const started = Date.now();
  try {
    const s = await attempt.resolve(controller.signal);
    if (!s.checked && !isLive && !/mpegurl/i.test(s.mimeType ?? '')) await assertStreamReadable(s.url, s.headers, controller.signal);
    return `  ✓ ${attempt.key}: ${[s.via, s.mimeType, s.bitrateKbps && `${s.bitrateKbps} kbps`].filter(Boolean).join(', ')} (${[`${Date.now() - started} ms`, ...(s.steps ?? [])].join(', ')})`;
  } catch (e) {
    const msg = controller.signal.aborted ? 'Zeitüberschreitung' : e instanceof Error ? e.message : String(e);
    return `  ✗ ${attempt.key}: ${msg}`;
  } finally {
    clearTimeout(timer);
  }
}

async function testProvider(provider: MusicProvider): Promise<string[]> {
  if (!provider.isAvailable()) return [`${provider.name}: ohne Schlüssel – übersprungen`];
  if (!isProviderActive(provider)) return [`${provider.name}: per Fern-Konfiguration abgeschaltet`];
  const query = TEST_QUERY[provider.id] ?? DEFAULT_QUERY;
  let track;
  try {
    const first = (await provider.search(query, { types: provider.supportedTypes.includes('track') ? ['track'] : undefined, limit: 5 }))[0];
    // Container (Album, Hörbuch, Podcast) → erster Titel daraus.
    track = first && provider.getAlbumTracks && !provider.supportedTypes.includes('track') ? (await provider.getAlbumTracks(first))[0] : first;
  } catch (e) {
    return [`${provider.name}: Suche „${query}“ fehlgeschlagen – ${e instanceof Error ? e.message : String(e)}`];
  }
  if (!track) return [`${provider.name}: Suche „${query}“ ohne Treffer`];
  const lines = [`${provider.name}: „${track.title}“ – ${track.artist} (${track.id})`];
  const attempts = [...(provider.streamAttempts?.(track, 'normal') ?? []), ...(provider.fallbackStreamAttempts?.(track, 'normal') ?? [])];
  // Nacheinander: YouTube-Wege teilen sich Sitzung und PO-Token.
  for (const attempt of attempts) {
    lines.push(isAttemptDisabled(remoteConfig(), attempt.key) ? `  – ${attempt.key}: per Fern-Konfiguration abgeschaltet` : await runAttempt(attempt, track.isLive));
  }
  return [...lines, ...(provider.diagnostics?.() ?? [])];
}

/** App-Version, aktives Update und Fern-Konfiguration (Diagnose, Master-Prompt v8.7). */
export function versionLines(): string[] {
  const s = remoteConfigStatus();
  let remote: string;
  if (!s.url) remote = 'nicht eingerichtet (keine Adresse)';
  else if (s.origin === 'eingebaut') remote = 'eingebaute Werte';
  else remote = `${s.version ?? 'ohne configVersion'} (${s.origin}, abgerufen ${new Date(s.fetchedAt ?? 0).toLocaleString('de-DE')})`;
  if (s.error) remote += ` – letzter Abruf fehlgeschlagen: ${s.error}`;
  return [...updateInfo(), `Fern-Konfiguration: ${remote}`];
}

/** Schickt den eingebauten Fingerabdruck an den Dienst; braucht kein Mikrofon. */
async function testRecognition(): Promise<string[]> {
  const started = Date.now();
  const line = await testSongRecognition().then(
    (r) => `  ${r.ok ? '✓' : '✗'} ${r.detail} (${Date.now() - started} ms)`,
    (e: unknown) => `  ✗ ${errorOf(e)} nach ${Date.now() - started} ms`,
  );
  return [...songRecognitionDiagnostics().slice(0, 1), line, ...songRecognitionDiagnostics().slice(1)];
}

/** Testet alle Quellen gleichzeitig und liefert den Bericht als Text. */
/** Diagnose-Bericht ohne Test: Versionen, letzte Abspielfehler und Ladezeiten, Songerkennung, Starts der App. */
export async function diagnosisReport(): Promise<string> {
  return withoutToken([...versionLines(), '', ...playbackErrorLines(), ...songRecognitionDiagnostics(), '', ...(await startLogLines())].join('\n'));
}

export async function testSources(): Promise<string> {
  const results = await Promise.all([...PROVIDERS.filter((p) => p.id !== 'local').map(testProvider), testRecognition()]);
  const report = [
    `HomeBeat ${Constants.expoConfig?.version ?? '–'} – Quellentest ${new Date().toLocaleString('de-DE')}`,
    ...versionLines(),
    '',
    ...hints([...results.flat(), ...playbackErrorLines()]),
    ...results.flatMap((lines) => [...lines, '']),
    ...playbackErrorLines(),
    ...dlnaServerLog(),
    '',
    ...(await startLogLines()),
  ].join('\n');
  return withoutToken(report);
}

/** Andere Adressen gehen, ein YouTube-Server nicht. */
function hints(lines: string[]): string[] {
  if (!lines.some((l) => l.includes(HOST_UNREACHABLE) || /googlevideo\.com.*(No address|UnknownHost)|UnknownHost.*googlevideo\.com/i.test(l)) || !lines.some((l) => l.includes('✓'))) return [];
  return ['Hinweis: Ein YouTube-Server ist nicht erreichbar. HomeBeat weicht auf einen anderen aus. Falls Songs trotzdem nicht laden: Flugmodus kurz an- und ausschalten. Hilft das nicht, blockiert vielleicht ein Werbeblocker – dann Privates DNS auf „Automatisch“ stellen.', ''];
}

const MB = 1024 * 1024;
const LONG_TEST_MS = 3 * 60_000;
const LONG_TEST_STEP_MS = 15_000;

const errorOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Liest einen Abschnitt ganz; Fehler bei jedem anderen Status als 206/200. */
async function readRange(s: ResolvedStream, from: number, to: number, timeoutMs: number): Promise<number> {
  const res = await fetchWithTimeout(s.url, { headers: { ...s.headers, Range: `bytes=${from}-${to}` }, timeoutMs });
  if (!res.ok) {
    res.body?.cancel().catch(() => undefined);
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.arrayBuffer()).byteLength;
}

/** Tempo eines Abrufs, höchstens `maxMs` lang gelesen. */
async function speed(url: string, headers: Record<string, string> | undefined, maxMs: number): Promise<string> {
  const started = Date.now();
  const res = await fetchWithTimeout(url, { headers: { ...headers, 'Accept-Encoding': 'identity' }, timeoutMs: 10_000 });
  if (!res.ok || !res.body) {
    res.body?.cancel().catch(() => undefined);
    throw new Error(`HTTP ${res.status}`);
  }
  const first = Date.now() - started;
  const reader = res.body.getReader();
  const timer = setTimeout(() => void reader.cancel().catch(() => undefined), maxMs);
  let bytes = 0;
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) bytes += part.value.length;
  } finally {
    clearTimeout(timer);
  }
  const ms = Date.now() - started;
  return `${Math.round(bytes / 1024)} KB in ${ms} ms = ${Math.round(bytes / 1.024 / ms)} KB/s (Antwort nach ${first} ms)`;
}

/** Ein Weg: Tempo mit den Kopfzeilen des Players (und zum Vergleich ohne Range), danach 3 Minuten lang dieselbe Adresse an wechselnden Stellen. */
async function longTest(attempt: StreamAttempt): Promise<string[]> {
  let s: ResolvedStream;
  try {
    s = await attempt.resolve();
  } catch (e) {
    return [`✗ ${attempt.key}: ${errorOf(e)}`];
  }
  const lines = [`✓ ${attempt.key}: Adresse da (${[...(s.steps ?? []), s.sizeBytes && `${(s.sizeBytes / MB).toFixed(1)} MB`].filter(Boolean).join(', ')})`];
  const since = Date.now();
  const sec = () => Math.round((Date.now() - since) / 1000);
  try {
    lines.push(`  ✓ wie der Player: ${await speed(s.url, playerHeaders(s), 20_000)}`);
    lines.push(`  – ohne Range (früher): ${await speed(s.url, s.headers, 4000)}`);
  } catch (e) {
    lines.push(`  ✗ Tempo: ${errorOf(e)} nach ${sec()} s`);
  }
  const size = s.sizeBytes ?? 2 * MB;
  for (let i = 1; Date.now() - since < LONG_TEST_MS; i++) {
    await new Promise((r) => setTimeout(r, LONG_TEST_STEP_MS));
    const from = Math.floor((size * ((i * 3) % 10)) / 10);
    try {
      await readRange(s, from, Math.min(from + MB / 4, size) - 1, 20_000);
    } catch (e) {
      return [...lines, `  ✗ Abbruch nach ${sec()} s bei ${(from / MB).toFixed(1)} MB: ${errorOf(e)}`];
    }
  }
  return [...lines, `  ✓ Adresse nach ${sec()} s noch gültig`];
}

/** Dauertest je YouTube-Weg. „frisch“ bleibt draußen, er würfe die Sitzung der übrigen Wege weg. */
export async function testYouTubeLong(): Promise<string> {
  const yt = PROVIDERS.find((p) => p.id === 'yt')!;
  const track = (await yt.search(DEFAULT_QUERY, { types: ['track'], limit: 5 }))[0];
  if (!track) throw new Error(`Suche „${DEFAULT_QUERY}“ ohne Treffer`);
  const attempts = [...(yt.streamAttempts?.(track, 'best') ?? []), ...(yt.fallbackStreamAttempts?.(track, 'best') ?? [])].filter(
    (a) => a.key !== 'yt-direct:frisch' && !isAttemptDisabled(remoteConfig(), a.key),
  );
  const results = await Promise.all(attempts.map(longTest));
  return withoutToken(
    [`HomeBeat ${Constants.expoConfig?.version ?? '–'} – YouTube-Dauertest ${new Date().toLocaleString('de-DE')}`, ...versionLines(), '', ...hints([...results.flat(), ...playbackErrorLines()]), `„${track.title}“ – ${track.artist} (${track.id})`, ...results.flat(), ...(yt.diagnostics?.() ?? []), '', ...playbackErrorLines()].join('\n'),
  );
}
