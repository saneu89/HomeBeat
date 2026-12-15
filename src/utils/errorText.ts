import { withoutToken } from './redact';

/** Meldungen von Android, React Native und den Diensten, die niemandem weiterhelfen → verständlicher Satz. */
const PLAIN: [RegExp, string][] = [
  [/network request failed|fetch failed|failed to fetch|unable to resolve host|failed to connect|connection (reset|refused|closed|abort)/i, 'Keine Verbindung. Prüfe WLAN oder mobile Daten und versuch es noch einmal.'],
  [/\babort(ed)?\b|timed? ?out|zeitüberschreitung/i, 'Die Antwort hat zu lange gedauert. Versuch es noch einmal.'],
  [/HTTP 429/, 'Zu viele Anfragen. Versuch es in ein paar Minuten noch einmal.'],
  [/HTTP 5\d\d/, 'Der Dienst hat gerade eine Störung. Versuch es später noch einmal.'],
  [/disk is full|SQLITE_FULL|ENOSPC|no space left/i, 'Der Speicher des Handys ist voll.'],
];

/** Fehlertext für Bildschirme und Hinweise. Für Diagnose und Fehlerdetails die Originalmeldung nehmen. */
export function errorText(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  return PLAIN.find(([pattern]) => pattern.test(raw))?.[1] ?? withoutToken(raw);
}
