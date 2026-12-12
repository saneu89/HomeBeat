import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useNavigation } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { PillButton } from '@/components/ui/PillButton';
import { StateView } from '@/components/ui/StateView';
import { addFavorites } from '@/database/importRepo';
import { createPlaylist, listPlaylists } from '@/database/playlistRepo';
import { resetFavoritesCache } from '@/services/favoritesStore';
import { pickFiles } from '@/services/files';
import { matchImports } from '@/services/importMatcher';
import { parseImportFiles } from '@/services/importParser';
import { playlistSheets } from '@/services/playlistStore';
import { toast } from '@/services/toastStore';
import { colors, fonts, radius, spacing } from '@/theme/theme';
import type { UnifiedItem } from '@/types/UnifiedItem';
import { pluralize } from '@/utils/format';

/** Eine Zeile der Auswahlliste; `favorites` = die gespeicherten Songs von Spotify. */
interface Choice {
  key: string;
  name: string;
  songs: UnifiedItem[];
  favorites: boolean;
  /** Es gibt schon eine eigene Playlist mit diesem Namen. */
  exists: boolean;
}

type State = { kind: 'pick'; error?: string } | { kind: 'busy'; message: string } | { kind: 'choose'; choices: Choice[] };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Playlists aus dem Spotify-Datenexport oder einer CSV-Datei übernehmen: Datei wählen, Playlists ankreuzen, speichern. */
export default function ImportScreen() {
  const navigation = useNavigation();
  const [state, setState] = useState<State>({ kind: 'pick' });
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());

  const pick = async () => {
    setState({ kind: 'busy', message: 'Datei wird gelesen …' });
    try {
      const files = await pickFiles();
      if (files.length === 0) return setState({ kind: 'pick' });
      const [result, own] = [parseImportFiles(files), await listPlaylists()];
      const names = new Set(own.map((p) => p.name));
      const choices: Choice[] = result.playlists.map((p, i) => ({ key: `p${i}`, name: p.name, songs: p.songs, favorites: false, exists: names.has(p.name) }));
      if (result.favorites.length > 0) choices.unshift({ key: 'favoriten', name: 'Favoriten', songs: result.favorites, favorites: true, exists: false });
      setChecked(new Set(choices.filter((c) => !c.exists).map((c) => c.key)));
      setState({ kind: 'choose', choices });
    } catch (e) {
      setState({ kind: 'pick', error: errorText(e) });
    }
  };

  const save = async (choices: Choice[]) => {
    const chosen = choices.filter((c) => checked.has(c.key));
    try {
      // Von hinten: Die Bibliothek zeigt neue Playlists zuerst, so bleibt die Reihenfolge der Datei.
      for (const [i, c] of [...chosen].reverse().entries()) {
        setState({ kind: 'busy', message: `Wird übernommen … ${i + 1} von ${chosen.length}` });
        if (c.favorites) await addFavorites(c.songs);
        else await createPlaylist(c.name, '🎶', c.songs);
      }
      toast.show(`📥 ${pluralize(chosen.length, 'Liste', 'Listen')} übernommen. Cover und Aufnahmen werden nach und nach ergänzt.`, 5000);
      // Wer während des Speicherns schon weitergegangen ist, bleibt, wo er ist.
      if (navigation.isFocused()) router.back();
    } catch (e) {
      setState({ kind: 'pick', error: `Nicht alles konnte übernommen werden: ${errorText(e)}` });
    } finally {
      resetFavoritesCache();
      playlistSheets.changed();
      void matchImports();
    }
  };

  const toggle = (key: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  if (state.kind === 'choose') {
    const { choices } = state;
    const allOn = checked.size === choices.length;
    return (
      <DetailScreen title="Playlist importieren">
        <FlatList
          data={choices}
          extraData={checked}
          keyExtractor={(c) => c.key}
          contentContainerStyle={styles.body}
          ListHeaderComponent={
            <View style={styles.head}>
              <Text style={styles.hint}>Wähle aus, was übernommen werden soll.</Text>
              <PillButton
                label={allOn ? 'Keine auswählen' : 'Alle auswählen'}
                onPress={() => setChecked(new Set(allOn ? [] : choices.map((c) => c.key)))}
                style={styles.small}
              />
            </View>
          }
          renderItem={({ item: c }) => {
            const on = checked.has(c.key);
            return (
              <Pressable
                onPress={() => toggle(c.key)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${c.name}, ${pluralize(c.songs.length, 'Song', 'Songs')}`}
                style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}>
                <Text style={styles.icon}>{c.favorites ? '❤' : '🎶'}</Text>
                <View style={styles.texts}>
                  <Text style={styles.name} numberOfLines={1}>
                    {c.name}
                  </Text>
                  <Text style={styles.hint} numberOfLines={1}>
                    {pluralize(c.songs.length, 'Song', 'Songs')}
                    {c.exists ? ' • gibt es schon, würde doppelt angelegt' : ''}
                  </Text>
                </View>
                <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? colors.accent : colors.textMuted} />
              </Pressable>
            );
          }}
        />
        <View style={styles.footer}>
          <PillButton
            label={`${pluralize(checked.size, 'Liste', 'Listen')} übernehmen`}
            variant="primary"
            onPress={() => save(choices)}
            disabled={checked.size === 0}
            style={styles.button}
          />
        </View>
      </DetailScreen>
    );
  }

  return (
    <DetailScreen title="Playlist importieren">
      <View style={styles.body}>
        {state.kind === 'busy' ? (
          <StateView kind="loading" message={state.message} />
        ) : (
          <>
            {state.error ? <StateView kind="error" title="Import nicht möglich" message={state.error} /> : null}
            <Text style={styles.hint}>
              Fordere bei Spotify unter Konto → Datenschutz → „Deine Daten herunterladen“ die Kontodaten an. Sobald die E-Mail da ist,
              lade die ZIP-Datei herunter und wähle sie hier aus. Alle Playlists und gespeicherten Songs werden übernommen.
            </Text>
            <PillButton label="Spotify-Datenexport (ZIP) auswählen" variant="primary" onPress={pick} style={styles.button} />
            <Text style={styles.hint}>
              Oder eine CSV-Datei, z. B. von Exportify. Playlists aus Amazon Music, Apple Music, Deezer oder YouTube Music lassen sich
              mit TuneMyMusic oder Soundiiz als CSV-Datei speichern.
            </Text>
            <PillButton label="CSV-Datei auswählen" onPress={pick} style={styles.button} />
          </>
        )}
      </View>
    </DetailScreen>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.screen, paddingVertical: spacing.xl, gap: spacing.lg },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  hint: { color: colors.textMuted, fontSize: fonts.size.caption, lineHeight: 18, flexShrink: 1 },
  small: { minHeight: 44, justifyContent: 'center' },
  button: { minHeight: 48, justifyContent: 'center' },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    minHeight: 52,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  itemPressed: { borderColor: colors.accentBorder, backgroundColor: colors.cardPressed },
  icon: { fontSize: 18 },
  texts: { flex: 1 },
  name: { color: colors.text, fontSize: fonts.size.md, fontWeight: fonts.weight.semibold },
  footer: { padding: spacing.screen, borderTopWidth: 1, borderTopColor: colors.border },
});
