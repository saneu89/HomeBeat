import { useEffect, useState } from 'react';

import { ConfirmDialog } from '@/components/ui/Sheet';
import { getConsent, needsNewConsent, setConsent, type Consent } from '@/services/observe';
import { toast } from '@/services/toastStore';
import { errorText } from '@/utils/errorText';

export const CONSENT_TEXT =
  'Stürzt HomeBeat ab oder lässt sich ein Song über keine Quelle abspielen, geht eine kurze Meldung an Sascha: was schiefging, ' +
  'App-Version, Handy-Modell, Sprache und ungefähres Land. Dazu einmal am Tag Zahlen zur Wiedergabe (wie viele Songs, wie schnell sie ' +
  'starteten, welcher Abrufweg klappte, WLAN oder mobil) und wie schnell die App startet, mit Akkustand und Netzart. ' +
  'Übermittelt wird das über Expo, den Dienst hinter den App-Updates. Keine Playlists, kein Verlauf, keine Songtitel, keine Suchen, ' +
  'keine Namen, keine Adressen. In der privaten Sitzung geht nichts raus. Ändern kannst du das jederzeit unter Einstellungen → Privatsphäre.';

/** Wer der ersten Fassung (nur Fehler) zugestimmt hat, liest das davor. */
const NEW_SCOPE = 'Die Fehlerberichte senden jetzt etwas mehr als bisher. Bei „Nein“ geht gar nichts mehr raus.\n\n';

/** Einmal fragen (v9.3, Block 7), nach der Erweiterung um Messwerte noch einmal; Wegwischen zählt als „Nein“. */
export function ConsentQuestion({ ready }: { ready: boolean }) {
  const [ask, setAsk] = useState(false);
  const [again, setAgain] = useState(false);
  useEffect(() => {
    if (!ready) return;
    Promise.all([getConsent(), needsNewConsent()]).then(([c, renew]) => {
      setAgain(renew);
      setAsk(c === null || renew);
    }, () => undefined);
  }, [ready]);
  const answer = (consent: Consent) => {
    setAsk(false);
    setConsent(consent).catch((e: unknown) => toast.show(`Konnte nicht gespeichert werden: ${errorText(e)}`, 4000));
  };
  return (
    <ConfirmDialog
      visible={ask}
      title="Fehlerberichte und Wiedergabe-Zahlen automatisch an Sascha senden?"
      message={again ? NEW_SCOPE + CONSENT_TEXT : CONSENT_TEXT}
      okLabel="Ja"
      cancelLabel="Nein"
      onOk={() => answer('granted')}
      onCancel={() => answer('not-granted')}
    />
  );
}
