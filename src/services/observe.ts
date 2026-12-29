import { Observe } from 'expo-observe';

import { getSetting, setSetting } from '@/database/settingsRepo';
import { withoutToken } from '@/utils/redact';

import { privateSession } from './privacy';

/**
 * Fehlerberichte und Messwerte über Expo Observe (v9.3). Gesammelt wird erst nach Zustimmung (Config-Plugin
 * `consent: 'not-granted'`, danach `Observe.setConsent`). Zwei Stufen: Wer der ersten Fassung (APK 0.7.1) zugestimmt hat
 * (`granted`), bekommt nur Fehler (`sampleRate: 0`), bis er der größeren Fassung zustimmt (`granted-2`: dazu
 * Startzeiten der App und die Tageszusammenfassung der Wiedergabe, `sampleRate: 1`). Keine Netzwerk-Spuren; `tti`
 * fällt weg, weil Observe daran den langsamsten Server-Namen hängt. Alles läuft durch `withoutToken`; Playlists,
 * Verlauf, Titel und Adressen gehen nie mit. Private Sitzung: Observe nimmt die Zustimmung zurück (sammelt nichts,
 * löscht Ungesendetes), ab dem nächsten Start gilt wieder die gespeicherte Wahl.
 * UI-frei: wird in index.ts als Erstes nach den Polyfills geladen.
 */

export type Consent = 'granted' | 'not-granted';
/** Gespeicherte Wahl: `granted` = alte Fassung (nur Fehler), `granted-2` = mit Messwerten. */
type StoredConsent = Consent | 'granted-2';

/** Eigene Kopie der Wahl (Observe nennt sie nicht); fehlt = noch nie gefragt. */
const CONSENT_KEY = 'observeConsent';
const FULL: StoredConsent = 'granted-2';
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

/** Gespeicherte Wahl, nach `setupObserve` synchron lesbar (null = noch nicht gelesen oder nie gefragt). */
let stored: StoredConsent | null = null;
const consentListeners = new Set<(full: boolean) => void>();

/** Messwerte (Startzeiten, Wiedergabe-Zusammenfassung) dürfen gezählt und gesendet werden. */
export const metricsAllowed = (): boolean => stored === FULL && allowed();
/** Meldet jede Änderung der Zustimmung (`true` = Messwerte erlaubt); beim Widerruf löschen Zähler ihre Daten. */
export const onConsentChange = (l: (full: boolean) => void): (() => boolean) => {
  consentListeners.add(l);
  return () => consentListeners.delete(l);
};

function applyConfig() {
  Observe.configure({
    sampleRate: metricsAllowed() ? 1 : 0,
    errorSampleRate: 1,
    errorHandlingEnabled: false,
    networkTraces: false,
    ignoredMetrics: ['expo.app_startup.tti'],
  });
}

async function loadConsent() {
  const value = await getSetting(CONSENT_KEY).catch(() => null);
  stored = value === 'granted' || value === 'not-granted' || value === FULL ? value : null;
  applyConfig();
  // Nach einer privaten Sitzung steht in Observe noch „nicht erlaubt“ – zurück auf die gespeicherte Wahl.
  if (stored === 'granted' || stored === FULL) await Observe.setConsent('granted').catch(() => undefined);
}

let consentLoaded: (() => void) | undefined;
const loadedPromise = new Promise<void>((resolve) => (consentLoaded = resolve));
/** Wartet, bis `setupObserve` die gespeicherte Wahl gelesen hat (die Wiedergabe-Sitzung kann vorher starten). */
export const whenConsentLoaded = (): Promise<void> => loadedPromise;

/** Ereignis mit Messwerten (z. B. `playback.daily`); nur mit neuer Zustimmung. Liefert, ob es aufgenommen wurde. */
export function logMetrics(name: string, attributes: Record<string, string | number | boolean>): boolean {
  if (!metricsAllowed()) return false;
  Observe.logEvent(name, { attributes });
  return true;
}

/** Warnung als Fehlermeldung mit eigenem Typ (z. B. „YouTube-Ablehnung“); nur mit neuer Zustimmung. */
export function reportWarning(name: string, message: string, attributes: Record<string, string | number | boolean>): boolean {
  if (!metricsAllowed()) return false;
  const error = new Error(message);
  error.name = name;
  error.stack = undefined;
  report(error, attributes);
  return true;
}

let privateBefore = false;
async function onPrivateChange() {
  const on = privateSession.get();
  if (on === privateBefore) return;
  privateBefore = on;
  applyConfig();
  if (stored !== 'granted' && stored !== FULL) return;
  if (on) {
    await Observe.dispatchEvents().catch(() => undefined); // was vorher gesammelt wurde, darf noch raus
    await Observe.setConsent('not-granted').catch(() => undefined);
    revokedThisLaunch = true;
  } else await Observe.setConsent('granted').catch(() => undefined); // wirkt erst beim nächsten Start
}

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
  applyConfig(); // bis die Wahl gelesen ist: höchstens Fehler
  void loadConsent().finally(() => consentLoaded?.());
  privateSession.subscribe(() => void onPrivateChange());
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
  return value === 'granted' || value === FULL ? 'granted' : value === 'not-granted' ? value : null;
}

/** Hat nur der alten Fassung (nur Fehler) zugestimmt → einmal neu fragen. */
export async function needsNewConsent(): Promise<boolean> {
  return (await getSetting(CONSENT_KEY)) === 'granted';
}

let revokedThisLaunch = false;

/** Ja/Nein beim Start und der Schalter unter Privatsphäre; „Ja“ gilt immer für den ganzen Umfang. */
export async function setConsent(consent: Consent): Promise<void> {
  await Observe.setConsent(consent);
  if (consent === 'not-granted') revokedThisLaunch = true;
  const value: StoredConsent = consent === 'granted' ? FULL : consent;
  await setSetting(CONSENT_KEY, value);
  stored = value;
  applyConfig();
  consentListeners.forEach((l) => l(value === FULL));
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
