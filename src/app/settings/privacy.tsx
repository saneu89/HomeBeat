import { useState } from 'react';

import { ActionRow, Group, SettingsPage, SwitchRow } from '@/components/settings/SettingsKit';
import { ConfirmDialog } from '@/components/ui/Sheet';
import { clearHistory, clearRecentSearches } from '@/database/searchRepo';
import { privateSession, usePrivateSession } from '@/services/privacy';
import { RecommendationService } from '@/services/RecommendationService';
import { toast } from '@/services/toastStore';
import { errorText } from '@/utils/errorText';

type Pending = 'history' | 'recommendations' | 'searches';

const ACTIONS: Record<Pending, { run: () => Promise<void>; done: string; title: string; message: string; ok: string }> = {
  history: {
    run: async () => {
      await clearHistory();
      await RecommendationService.forget();
    },
    done: '🗑 Verlauf gelöscht',
    title: 'Verlauf löschen?',
    message:
      'Alle gehörten Songs werden vergessen, auch „Kürzlich gehört“ und „Weiterhören“. Die Kacheln unter „Für dich“ erscheinen erst wieder, wenn du genug gehört hast. Playlists und Favoriten bleiben.',
    ok: 'Löschen',
  },
  recommendations: {
    run: () => RecommendationService.reset(),
    done: 'Empfehlungen zurückgesetzt',
    title: 'Empfehlungen zurücksetzen?',
    message:
      'Was du bisher gehört hast, zählt nicht mehr für Vorschläge. Dein Verlauf, deine Favoriten, Playlists und Lieblingskünstler bleiben, aus ihnen entstehen neue Empfehlungen.',
    ok: 'Zurücksetzen',
  },
  searches: {
    run: clearRecentSearches,
    done: '🗑 Letzte Suchen gelöscht',
    title: 'Letzte Suchen löschen?',
    message: 'Die Liste unter dem Suchfeld wird geleert.',
    ok: 'Löschen',
  },
};

/** Privatsphäre: Private Sitzung, Verlauf, Empfehlungen und letzte Suchen löschen. */
export default function PrivacySettingsScreen() {
  const isPrivate = usePrivateSession();
  const [pending, setPending] = useState<Pending | null>(null);
  const action = pending && ACTIONS[pending];

  const confirm = async () => {
    setPending(null);
    if (!action) return;
    try {
      await action.run();
      toast.show(action.done);
    } catch (e) {
      toast.show(`Löschen fehlgeschlagen: ${errorText(e)}`, 4000);
    }
  };

  return (
    <SettingsPage title="Privatsphäre">
      <Group>
        <SwitchRow
          label="Private Sitzung"
          desc="Gehörte Songs und Suchen werden nicht gespeichert und fließen nicht in Empfehlungen ein. Endet, wenn du die App schließt."
          value={isPrivate}
          onChange={privateSession.set}
        />
      </Group>
      <Group title="Löschen">
        <ActionRow label="Verlauf löschen" desc="Gehörte Songs – auch die Grundlage für „Für dich“ und „Kürzlich gehört“" onPress={() => setPending('history')} danger />
        <ActionRow label="Empfehlungen zurücksetzen" desc="Vorschläge fangen von vorn an, dein Verlauf bleibt" onPress={() => setPending('recommendations')} danger />
        <ActionRow label="Letzte Suchen löschen" onPress={() => setPending('searches')} danger />
      </Group>
      <ConfirmDialog
        visible={pending !== null}
        title={action?.title ?? ''}
        message={action?.message ?? ''}
        okLabel={action?.ok ?? ''}
        onOk={confirm}
        onCancel={() => setPending(null)}
      />
    </SettingsPage>
  );
}
