import { useState } from 'react';

import { ActionRow, Group, SettingsPage, SwitchRow } from '@/components/settings/SettingsKit';
import { ConfirmDialog } from '@/components/ui/Sheet';
import { clearHistory, clearRecentSearches } from '@/database/searchRepo';
import { privateSession, usePrivateSession } from '@/services/privacy';
import { toast } from '@/services/toastStore';

type Pending = 'history' | 'searches' | null;

/** Privatsphäre: Private Sitzung, Verlauf und letzte Suchen löschen. */
export default function PrivacySettingsScreen() {
  const isPrivate = usePrivateSession();
  const [pending, setPending] = useState<Pending>(null);

  const confirm = async () => {
    const what = pending;
    setPending(null);
    try {
      if (what === 'history') await clearHistory();
      else if (what === 'searches') await clearRecentSearches();
      toast.show(what === 'history' ? '🗑 Verlauf gelöscht' : '🗑 Letzte Suchen gelöscht');
    } catch (e) {
      toast.show(`Löschen fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`, 4000);
    }
  };

  return (
    <SettingsPage title="Privatsphäre">
      <Group>
        <SwitchRow
          label="Private Sitzung"
          desc="Gehörte Songs und Suchen werden nicht gespeichert und fließen nicht in „Für dich“ ein. Endet, wenn du die App schließt."
          value={isPrivate}
          onChange={privateSession.set}
        />
      </Group>
      <Group title="Löschen">
        <ActionRow label="Verlauf löschen" desc="Gehörte Songs – auch die Grundlage für „Für dich“ und „Zuletzt gehört“" onPress={() => setPending('history')} danger />
        <ActionRow label="Letzte Suchen löschen" onPress={() => setPending('searches')} danger />
      </Group>
      <ConfirmDialog
        visible={pending !== null}
        title={pending === 'history' ? 'Verlauf löschen?' : 'Letzte Suchen löschen?'}
        message={
          pending === 'history'
            ? 'Alle gehörten Songs werden vergessen. Die Kacheln unter „Für dich“ erscheinen erst wieder, wenn du genug gehört hast. Playlists und Favoriten bleiben.'
            : 'Die Liste unter dem Suchfeld wird geleert.'
        }
        okLabel="Löschen"
        onOk={confirm}
        onCancel={() => setPending(null)}
      />
    </SettingsPage>
  );
}
