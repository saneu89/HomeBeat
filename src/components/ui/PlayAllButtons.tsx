import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AudioPlayerService } from '@/services/AudioPlayerService';
import { toast } from '@/services/toastStore';
import { spacing } from '@/theme/theme';
import type { UnifiedItem } from '@/types/UnifiedItem';
import { errorText } from '@/utils/errorText';
import { shuffled } from '@/utils/shuffle';

import { PillButton } from './PillButton';

/** „Alle abspielen“ und „Zufallswiedergabe“. `getItems` darf erst noch nachladen (z. B. alle Seiten einer Liste); `context` = Album, Playlist … für „Kürzlich gehört“. */
export function PlayAllButtons({ getItems, disabled, context }: { getItems: () => Promise<UnifiedItem[]>; disabled?: boolean; context?: UnifiedItem }) {
  const [busy, setBusy] = useState(false);

  const run = async (shuffle: boolean) => {
    setBusy(true);
    try {
      // Importierte Songs ohne Quelle würden die Wiedergabe anhalten.
      const items = (await getItems()).filter((i) => !i.unresolved);
      if (items.length === 0) {
        toast.show('Keine Songs gefunden.');
        return;
      }
      await AudioPlayerService.playItems(shuffle ? shuffled(items) : items, 0, undefined, context);
    } catch (e) {
      toast.show(`Songs konnten nicht geladen werden: ${errorText(e)}`, 4000);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.row}>
      <PillButton
        label={busy ? 'Songs werden gesammelt …' : '▶ Alle abspielen'}
        variant="primary"
        disabled={busy || disabled}
        onPress={() => run(false)}
      />
      <PillButton label="🔀 Zufallswiedergabe" disabled={busy || disabled} onPress={() => run(true)} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
});
