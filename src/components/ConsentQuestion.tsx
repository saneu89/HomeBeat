import { useEffect, useState } from 'react';

import { ConfirmDialog } from '@/components/ui/Sheet';
import { getConsent, setConsent, type Consent } from '@/services/observe';
import { toast } from '@/services/toastStore';
import { errorText } from '@/utils/errorText';

export const CONSENT_TEXT =
  'Stürzt HomeBeat ab oder lässt sich ein Song über keine Quelle abspielen, geht eine kurze Meldung an Sascha: was schiefging, ' +
  'App-Version, Handy-Modell und ungefähres Land. Übermittelt wird sie über Expo, den Dienst hinter den App-Updates. ' +
  'Keine Playlists, kein Verlauf, keine Suchen, keine Namen. Ändern kannst du das jederzeit unter Einstellungen → Privatsphäre.';

/** Einmal fragen (v9.3, Block 7); Wegwischen zählt als „Nein“. */
export function ConsentQuestion({ ready }: { ready: boolean }) {
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    if (ready) getConsent().then((c) => setAsk(c === null), () => undefined);
  }, [ready]);
  const answer = (consent: Consent) => {
    setAsk(false);
    setConsent(consent).catch((e: unknown) => toast.show(`Konnte nicht gespeichert werden: ${errorText(e)}`, 4000));
  };
  return (
    <ConfirmDialog
      visible={ask}
      title="Fehlerberichte automatisch an Sascha senden?"
      message={CONSENT_TEXT}
      okLabel="Ja"
      cancelLabel="Nein"
      onOk={() => answer('granted')}
      onCancel={() => answer('not-granted')}
    />
  );
}
