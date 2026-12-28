import { remoteConfig } from '@/services/RemoteConfigService';

import { shazamClient } from './client';
import { querySignature, recentQueries, type RecognizedSong } from './query';
import { microphone, startRecording } from './recorder';
import { Resampler, SignatureGenerator, toBase64 } from './signature';
import { TEST_SIGNATURE } from './testSignature';

/**
 * Songerkennung über den Shazam-Dienst (Plan v9.2). Einzige Schnittstelle für den Rest der App:
 * `recognizeSong()`, `songRecognitionAvailable()` und die Diagnose. Inoffiziell (Entscheidung Nutzer, privat).
 */
export type { RecognizedSong } from './query';
export { microphoneAccess, requestMicrophone, type MicrophoneAccess } from './recorder';

export type Recognition = { kind: 'match'; song: RecognizedSong } | { kind: 'none' } | { kind: 'unavailable'; reason: string } | { kind: 'cancelled' };

/** Abfragen nach so viel Ton: früh erkennen, sonst mit mehr Aufnahme wiederholen (höchstens drei). */
export const CHECKPOINTS_MS = [4000, 8000, 12000];
/** Kommt so lange nach dem erwarteten Zeitpunkt kein Ton, gilt das Mikrofon als gestört. */
const AUDIO_GRACE_MS = 4000;

/** Mikrofon in dieser APK vorhanden und nicht per Fern-Konfiguration abgeschaltet. */
export function songRecognitionAvailable(): boolean {
  return !!microphone && remoteConfig().shazam?.enabled !== false;
}

/**
 * Hört zu, bis ein Song erkannt ist oder 12 s Ton gesammelt sind. Der Ton bleibt im Speicher, verschickt wird nur
 * der Fingerabdruck. `signal` bricht ab (Abbrechen, App im Hintergrund, Anruf).
 */
export async function recognizeSong(signal: AbortSignal): Promise<Recognition> {
  const generator = new SignatureGenerator();
  let resampler: Resampler | undefined;
  let resamplerRate = 0;
  let wake = () => {};
  let stop: (() => void) | undefined;
  const onAbort = () => wake();
  signal.addEventListener('abort', onAbort);

  // Wartet, bis genug Ton da ist; false = Mikrofon liefert nicht oder abgebrochen.
  const enough = (ms: number, deadline: number) =>
    new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), Math.max(0, deadline - Date.now()));
      wake = () => {
        if (signal.aborted || generator.durationMs >= ms) {
          clearTimeout(timer);
          resolve(!signal.aborted);
        }
      };
      wake();
    });

  try {
    stop = await startRecording((samples, rate) => {
      if (!resampler || rate !== resamplerRate) [resampler, resamplerRate] = [new Resampler(rate), rate];
      generator.add(resampler.process(samples, 1));
      wake();
    });
    const started = Date.now();
    let failures = 0;
    let lastError = '';
    for (const at of CHECKPOINTS_MS) {
      if (!(await enough(at, started + at + AUDIO_GRACE_MS))) {
        return signal.aborted ? { kind: 'cancelled' } : { kind: 'unavailable', reason: 'Das Mikrofon liefert keinen Ton.' };
      }
      if (at === CHECKPOINTS_MS[CHECKPOINTS_MS.length - 1]) stop();
      try {
        const { match } = await querySignature(toBase64(generator.signature()), generator.durationMs, signal);
        if (match) return { kind: 'match', song: match };
      } catch (e) {
        if (signal.aborted) return { kind: 'cancelled' };
        failures++;
        lastError = e instanceof Error ? e.message : String(e);
      }
    }
    return failures === CHECKPOINTS_MS.length ? { kind: 'unavailable', reason: lastError } : { kind: 'none' };
  } catch (e) {
    return signal.aborted ? { kind: 'cancelled' } : { kind: 'unavailable', reason: e instanceof Error ? e.message : String(e) };
  } finally {
    signal.removeEventListener('abort', onAbort);
    stop?.();
  }
}

/** „Quellen testen“: schickt einen fest eingebauten Fingerabdruck und erwartet den bekannten Song. */
export async function testSongRecognition(): Promise<{ ok: boolean; detail: string }> {
  const client = shazamClient();
  if (!client.enabled) return { ok: false, detail: 'per Fern-Konfiguration abgeschaltet' };
  const { match } = await querySignature(TEST_SIGNATURE.base64, TEST_SIGNATURE.sampleMs);
  return match?.title === TEST_SIGNATURE.title
    ? { ok: true, detail: `Testsignatur erkannt: ${match.artist} – ${match.title}` }
    : { ok: false, detail: match ? `Falscher Treffer: ${match.artist} – ${match.title}` : 'Testsignatur nicht erkannt' };
}

/** Für Diagnose und Bericht: Mikrofon, Schalter und die letzten Abfragen (ohne Fingerabdrücke). */
export function songRecognitionDiagnostics(): string[] {
  const time = (at: number) => new Date(at).toLocaleTimeString('de-DE');
  return [
    `Songerkennung: ${!microphone ? 'nicht in dieser App-Version' : shazamClient().enabled ? 'an' : 'per Fern-Konfiguration aus'}`,
    ...recentQueries().map((q) => `  ${time(q.at)}: ${q.seconds} s Ton, ${q.status ? `HTTP ${q.status}, ` : ''}${q.ms} ms → ${q.result}`),
  ];
}
