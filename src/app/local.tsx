import { useState } from 'react';
import { FlatList, Linking, Text, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { PillButton } from '@/components/ui/PillButton';
import { PlayAllButtons } from '@/components/ui/PlayAllButtons';
import { SongCard } from '@/components/ui/SongCard';
import { SortChips } from '@/components/ui/SortChips';
import { StateView } from '@/components/ui/StateView';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { requestLocalMusic, scanLocalMusic, useLocalMusic } from '@/services/localMusic';
import { toast } from '@/services/toastStore';
import { fonts, spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';
import { pluralize } from '@/utils/format';
import { LOCAL_FIELDS, sortLocal, type LocalField } from '@/utils/lists';
import { NAME_ORDERS, type NameOrder } from '@/utils/sortName';

/** „Auf diesem Handy“: alle eigenen Musikdateien. Nach der Berechtigung wird erst hier gefragt. */
export default function LocalMusicScreen() {
  const styles = useStyles();
  const tracks = useLocalMusic();
  const [field, setField] = useState<LocalField>('title');
  const [order, setOrder] = useState<NameOrder>('name');
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      toast.show(errorText(e), 4000);
    }
    setBusy(false);
  };

  const allow = () =>
    run(async () => {
      const result = await requestLocalMusic();
      setBlocked(result === 'blocked');
      if (result === 'denied') toast.show('Ohne Zugriff kann HomeBeat deine Musikdateien nicht anzeigen.');
    });

  const rescan = () =>
    run(async () => {
      const error = await scanLocalMusic();
      toast.show(error ? `Einlesen fehlgeschlagen: ${error}` : 'Musikdateien neu eingelesen.');
    });

  const items = sortLocal(tracks ?? [], field, order);

  return (
    <DetailScreen title="Auf diesem Handy">
      {!tracks ? (
        <View style={styles.list}>
          {busy ? (
            <StateView kind="loading" />
          ) : (
            <>
              <StateView
                kind="empty"
                icon="📱"
                title="Deine eigene Musik"
                message={
                  blocked
                    ? 'Android fragt nicht noch einmal. Erlaube den Zugriff in den Einstellungen unter „Berechtigungen“ und tippe dann auf „Zugriff erlauben“.'
                    : 'HomeBeat zeigt die Musikdateien, die auf deinem Handy liegen, und spielt sie ohne Internet. Dafür braucht die App Zugriff auf Musik und Audio.'
                }
              />
              <PillButton label="Zugriff erlauben" variant="primary" onPress={allow} />
              {blocked ? <PillButton label="Einstellungen öffnen" onPress={() => void Linking.openSettings()} /> : null}
            </>
          )}
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          initialNumToRender={12}
          windowSize={7}
          ListHeaderComponent={
            <View style={styles.header}>
              <Text style={styles.count}>{pluralize(items.length, 'Song', 'Songs')}</Text>
              <PlayAllButtons getItems={async () => items} disabled={items.length === 0} />
              <SortChips orders={LOCAL_FIELDS} value={field} onChange={setField} />
              <SortChips orders={NAME_ORDERS} value={order} onChange={setOrder} />
              <PillButton label={busy ? 'Wird eingelesen …' : '🔄 Neu einlesen'} disabled={busy} onPress={rescan} />
            </View>
          }
          ListEmptyComponent={
            <StateView kind="empty" icon="📱" title="Keine Musikdateien gefunden" message="Kopiere Musik auf dein Handy, zum Beispiel in den Ordner „Music“, und tippe auf „Neu einlesen“. Sehr kurze Dateien und ausgeblendete Ordner fehlen hier (Einstellungen → Lokale Musik)." />
          }
          renderItem={({ item }) => (
            <SongCard
              item={item}
              detail={field === 'folder' ? item.folder : undefined}
              onPress={() => AudioPlayerService.playItems(items, items.indexOf(item))}
            />
          )}
        />
      )}
    </DetailScreen>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  list: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
  header: { gap: spacing.lg, marginBottom: spacing.sm, alignItems: 'flex-start' },
  count: { color: colors.textMuted, fontSize: fonts.size.caption },
}));
