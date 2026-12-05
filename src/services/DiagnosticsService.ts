import Constants from 'expo-constants';

import { PROVIDERS } from '@/providers';
import type { MusicProvider } from '@/providers/MusicProvider';

import { playerStore } from './playerStore';
import { assertStreamReadable } from './streams/fetchUtils';
import type { StreamAttempt } from './streams/types';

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
  podcastindex: 'Deutschlandfunk',
  radiobrowser: 'SWR3',
};
const DEFAULT_QUERY = 'Daft Punk Get Lucky';
const ATTEMPT_TIMEOUT_MS = 15_000;

async function runAttempt(attempt: StreamAttempt): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
  const started = Date.now();
  try {
    const s = await attempt.resolve(controller.signal);
    if (!/mpegurl/i.test(s.mimeType ?? '')) await assertStreamReadable(s.url, s.headers, controller.signal);
    return `  ✓ ${attempt.key}: ${[s.via, s.mimeType, s.bitrateKbps && `${s.bitrateKbps} kbps`].filter(Boolean).join(', ')} (${Date.now() - started} ms)`;
  } catch (e) {
    const msg = controller.signal.aborted ? 'Zeitüberschreitung' : e instanceof Error ? e.message : String(e);
    return `  ✗ ${attempt.key}: ${msg}`;
  } finally {
    clearTimeout(timer);
  }
}

async function testProvider(provider: MusicProvider): Promise<string[]> {
  if (!provider.isAvailable()) return [`${provider.name}: ohne Schlüssel – übersprungen`];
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
  for (const attempt of attempts) lines.push(await runAttempt(attempt));
  return lines;
}

/** Testet alle Quellen gleichzeitig und liefert den Bericht als Text. */
export async function testSources(): Promise<string> {
  const results = await Promise.all(PROVIDERS.map(testProvider));
  const { error, errorDetails } = playerStore.get();
  return [
    `HomeBeat ${Constants.expoConfig?.version ?? '–'} – Quellentest ${new Date().toLocaleString('de-DE')}`,
    '',
    ...results.flatMap((lines) => [...lines, '']),
    ...(error ? ['Letzter Wiedergabefehler:', error, ...errorDetails.map((d) => `  ${d}`)] : []),
  ].join('\n');
}
