import { Observe } from 'expo-observe';

import { getSetting, setSetting } from '@/database/settingsRepo';
import { withoutToken } from '@/utils/redact';

import { privateSession } from './privacy';

/**
 * Fehlerberichte über Expo Observe (v9.3, Block 7). Nur `reportError`, keine Metriken (`sampleRate: 0`), keine
 * Netzwerk-Spuren, nichts mit Abo. Gesammelt wird erst nach Zustimmung (Config-Plugin `consent: 'not-granted'`,
 * danach `Observe.setConsent`). Alles läuft durch `withoutToken`; Playlists und Verlauf gehen nie mit.
 * In der privaten Sitzung wird nichts gemeldet. UI-frei: wird in index.ts als Erstes nach den Polyfills geladen.
 */

export type Consent = 'granted' | 'not-granted';

/** Eigene Kopie der Wahl (Observe nennt sie nicht); fehlt = noch nie gefragt. */
const CONSENT_KEY = 'observeConsent';
const THROTTLE_KEY = 'observeSent';
const HOUR_MS = 60 * 60 * 1000;

// Grenzen für „Bericht direkt senden“; Observe selbst kennt nur höchstens 128 Attribute je Eintrag.
export const MAX_MESSAGE = 2000;
export const MAX_NAME = 60;
export const MAX_REPORT = 20000;

/** Ein Fehler mit bereinigtem Text und Stack; der Typ (z. B. TypeError) bleibt. */
export function cleanError(error: unknown): Error {
  const source = error instanceof Error ? error : new Error(String(error));
  const clean = new Error(withoutToken(source.message));
  clean.name = source.name;
  clean.stack = source.stack ? withoutToken(source.stack) : undefined;
  return clean;
}

const allowed = () => !privateSession.get();

function report(error: Error, attributes: Record<string, string | number | boolean>) {
  if (!allowed()) return;
  const clean: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(attributes)) clean[k] = typeof v === 'string' ? withoutToken(v) : v;
  Observe.reportError(error, { attributes: clean });
}

let installed = false;

/**
 * Einrichten. Unbehandelte Fehler meldet nicht Observe selbst (Fehlertexte könnten Adressen mit Token enthalten),
 * sondern ein eigener Handler mit bereinigtem Text vor dem bisherigen.
 */
export function setupObserve(): void {
  if (installed) return;
  installed = true;
  Observe.configure({ sampleRate: 0, errorSampleRate: 1, errorHandlingEnabled: false, networkTraces: false });
  const previous = ErrorUtils.getGlobalHandler();
  ErrorUtils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
    try {
      report(cleanError(error), { 'homebeat.art': 'absturz', 'homebeat.fatal': !!isFatal });
    } catch {
      // Melden darf den eigentlichen Fehler nie verdecken.
    }
    previous(error, isFatal);
  });
}

/** Ein Bildschirm ist abgestürzt (CrashScreen). */
export function reportCrash(error: Error, componentStack?: string): void {
  report(cleanError(error), { 'homebeat.art': 'bildschirm', ...(componentStack && { 'homebeat.komponenten': componentStack.slice(0, 4000) }) });
}

/** Ursache eines endgültigen Abspielfehlers: Quelle und je Weg der HTTP-Status oder Fehlercode, ohne Song. */
export function playbackCause(source: string, details: readonly string[]): { key: string; ways: string } {
  const ways = details.flatMap((d) => {
    const way = /^([\w-]+(?::[\w-]+)?):\s/.exec(d)?.[1];
    if (!way) return [];
    const status = /HTTP (\d{3})/.exec(d)?.[1] ?? /\b([A-Z][A-Z_]{3,})\b/.exec(d.slice(way.length))?.[1];
    return [`${way} ${status ?? 'Fehler'}`];
  });
  const unique = [...new Set(ways)];
  return { key: `${source}|${unique.join(',')}`, ways: unique.join(', ') };
}

let sent: Record<string, number> | null = null;

/**
 * Endgültiger Abspielfehler (kein Weg ging mehr): je Ursache höchstens einmal pro Stunde, auch über Neustarts.
 * Liefert, ob gemeldet wurde.
 */
export async function reportPlaybackFailure(source: string, message: string, details: readonly string[], now = Date.now()): Promise<boolean> {
  if (!allowed()) return false;
  const cause = playbackCause(source, details);
  if (!sent) {
    try {
      sent = JSON.parse((await getSetting(THROTTLE_KEY)) ?? '{}') as Record<string, number>;
    } catch {
      sent = {};
    }
  }
  const last = sent[cause.key];
  if (last !== undefined && now - last < HOUR_MS) return false;
  for (const [k, at] of Object.entries(sent)) if (now - at >= HOUR_MS) delete sent[k];
  sent[cause.key] = now;
  await setSetting(THROTTLE_KEY, JSON.stringify(sent)).catch(() => undefined);
  // Songtitel stehen in „…“ – sie gehören nicht in den Bericht (wäre ein Stück Verlauf).
  const error = new Error(`Abspielfehler (${source}): ${withoutToken(message).replace(/„[^“]*“/g, '„…“')}`);
  error.name = 'Abspielfehler';
  report(error, { 'homebeat.art': 'abspielfehler', 'homebeat.quelle': source, 'homebeat.wege': cause.ways || 'keine' });
  return true;
}

// ── Zustimmung ────────────────────────────────────────────

export async function getConsent(): Promise<Consent | null> {
  const value = await getSetting(CONSENT_KEY);
  return value === 'granted' || value === 'not-granted' ? value : null;
}

let revokedThisLaunch = false;

/** Ja/Nein beim ersten Start und der Schalter unter Privatsphäre. */
export async function setConsent(consent: Consent): Promise<void> {
  await Observe.setConsent(consent);
  if (consent === 'not-granted') revokedThisLaunch = true;
  await setSetting(CONSENT_KEY, consent);
}

/** Nach einem Widerruf startet Observe erst beim nächsten App-Start wieder (Doku „Ask for user consent“). */
export const needsRestart = (): boolean => revokedThisLaunch;

// ── Bericht direkt senden ─────────────────────────────────

export interface DirectReport {
  message: string;
  name?: string;
  /** Diagnose-Bericht (Versionen, letzte Fehler, Starts). */
  report?: string;
}

/** Was tatsächlich gesendet würde – für die Vorschau. */
export function reportPreview({ message, name, report: text }: DirectReport): { message: string; name: string; report: string } {
  return {
    message: withoutToken(message.trim()).slice(0, MAX_MESSAGE),
    name: withoutToken((name ?? '').trim()).slice(0, MAX_NAME),
    report: withoutToken(text ?? '').slice(0, MAX_REPORT),
  };
}

/**
 * Schickt den Bericht als Fehlermeldung „Bericht“. Observe sagt nicht, ob er angekommen ist: `dispatchEvents` endet
 * auch ohne Internet. Deshalb nur 'queued' (liegt auf dem Handy, geht mit, sobald Internet da ist) oder 'handed'
 * (Internet war da und das Absenden ist durchgelaufen).
 */
export async function sendReport(input: DirectReport, online: boolean): Promise<'queued' | 'handed' | 'private'> {
  if (!allowed()) return 'private';
  const { message, name, report: text } = reportPreview(input);
  const error = new Error(`Bericht: ${message.slice(0, 200)}`);
  error.name = 'Bericht';
  error.stack = undefined;
  report(error, { 'homebeat.art': 'bericht', 'homebeat.nachricht': message, ...(name && { 'homebeat.name': name }), ...(text && { 'homebeat.diagnose': text }) });
  if (!online) return 'queued';
  const done = await Promise.race([Observe.dispatchEvents().then(() => true, () => false), new Promise<boolean>((r) => setTimeout(() => r(false), 15000))]);
  return done ? 'handed' : 'queued';
}

/** Nur in der Diagnose: ein Testfehler, um den Weg bis zum Dashboard zu prüfen. */
export function reportTestError(): void {
  const error = new Error('Testfehler aus der Diagnose');
  error.name = 'Testfehler';
  report(error, { 'homebeat.art': 'test' });
}
