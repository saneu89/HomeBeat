import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useNavigation } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { PillButton } from '@/components/ui/PillButton';
import { StateView } from '@/components/ui/StateView';
import { addFollowedArtist } from '@/database/artistRepo';
import { addFavorites } from '@/database/importRepo';
import { createPlaylist, listPlaylists } from '@/database/playlistRepo';
import { resetFavoritesCache } from '@/services/favoritesStore';
import { pickFiles } from '@/services/files';
import { followStore } from '@/services/followStore';
import { matchImports } from '@/services/importMatcher';
import { parseImportFiles, uniqueName } from '@/services/importParser';
import { playlistSheets } from '@/services/playlistStore';
import { toast } from '@/services/toastStore';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import type { UnifiedItem } from '@/types/UnifiedItem';
import { pluralize } from '@/utils/format';

/** Eine Zeile der Auswahlliste; `kind` favorites = gespeicherte Songs, artists = gefolgte Künstler von Spotify (`songs` sind dann Künstler). */
interface Choice {
  key: string;
  name: string;
  songs: UnifiedItem[];
  kind: 'playlist' | 'favorites' | 'artists';
}

const ICON = { playlist: '🎶', favorites: '❤', artists: '🎤' } as const;
const countOf = (c: Choice) => (c.kind === 'artists' ? `${c.songs.length} Künstler` : pluralize(c.songs.length, 'Song', 'Songs'));

type State = { kind: 'pick'; error?: string } | { kind: 'busy'; message: string } | { kind: 'choose'; choices: Choice[] };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Playlists aus dem Spotify-Datenexport oder einer CSV-Datei übernehmen: Datei wählen, Playlists ankreuzen, speichern. */
export default function ImportScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const navigation = useNavigation();
  const [state, setState] = useState<State>({ kind: 'pick' });
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  /** Vor dem Speichern geänderte Playlistnamen. */
  const [names, setNames] = useState<Readonly<Record<string, string>>>({});

  const pick = async () => {
    setState({ kind: 'busy', message: 'Datei wird gelesen …' });
    try {
      const files = await pickFiles();
      if (files.length === 0) return setState({ kind: 'pick' });
      const [result, own] = [parseImportFiles(files), await listPlaylists()];
      // Doppelte Namen (eigene Playlists oder mehrfach in der Datei) bekommen „(2)“, „(3)“ …
      const taken = own.map((p) => p.name);
      const choices: Choice[] = result.playlists.map((p, i) => {
        const name = uniqueName(p.name, taken);
        taken.push(name);
        return { key: `p${i}`, name, songs: p.songs, kind: 'playlist' };
      });
      if (result.favorites.length > 0) choices.unshift({ key: 'favoriten', name: 'Favoriten', songs: result.favorites, kind: 'favorites' });
      if (result.artists.length > 0) choices.unshift({ key: 'kuenstler', name: 'Lieblingskünstler', songs: result.artists, kind: 'artists' });
      setNames({});
      setChecked(new Set(choices.map((c) => c.key)));
      setState({ kind: 'choose', choices });
    } catch (e) {
      setState({ kind: 'pick', error: errorText(e) });
    }
  };

  const save = async (choices: Choice[]) => {
    const chosen = choices.filter((c) => checked.has(c.key));
    try {
      // Auch ein von Hand geänderter Name wird nicht doppelt; leer → „Meine Playlist #n“ (createPlaylist).
      const taken = (await listPlaylists()).map((p) => p.name);
      const finalName = new Map<string, string>();
      for (const c of chosen) {
        const typed = (names[c.key] ?? c.name).trim();
        const name = typed ? uniqueName(typed, taken) : '';
        taken.push(name);
        finalName.set(c.key, name);
      }
      // Von hinten: Die Bibliothek zeigt neue Playlists zuerst, so bleibt die Reihenfolge der Datei.
      for (const [i, c] of [...chosen].reverse().entries()) {
        setState({ kind: 'busy', message: `Wird übernommen … ${i + 1} von ${chosen.length}` });
        if (c.kind === 'favorites') await addFavorites(c.songs);
        else if (c.kind === 'artists') for (const a of c.songs) await addFollowedArtist(a);
        else await createPlaylist(finalName.get(c.key) ?? c.name, '🎶', c.songs);
      }
      toast.show(`📥 ${pluralize(chosen.length, 'Liste', 'Listen')} übernommen. Cover und Aufnahmen werden nach und nach ergänzt.`, 5000);
      // Wer während des Speicherns schon weitergegangen ist, bleibt, wo er ist.
      if (navigation.isFocused()) router.back();
    } catch (e) {
      setState({ kind: 'pick', error: `Nicht alles konnte übernommen werden: ${errorText(e)}` });
    } finally {
      resetFavoritesCache();
      await followStore.reload();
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
          extraData={[checked, names]}
          keyExtractor={(c) => c.key}
          contentContainerStyle={styles.body}
          ListHeaderComponent={
            <View style={styles.head}>
              <Text style={styles.hint}>Wähle aus, was übernommen werden soll. Namen lassen sich vorher ändern.</Text>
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
                accessibilityLabel={`${c.name}, ${countOf(c)}`}
                style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}>
                <Text style={styles.icon}>{ICON[c.kind]}</Text>
                <View style={styles.texts}>
                  {c.kind !== 'playlist' ? (
                    <Text style={styles.name} numberOfLines={1}>
                      {c.name}
                    </Text>
                  ) : (
                    <TextInput
                      value={names[c.key] ?? c.name}
                      onChangeText={(t) => setNames((prev) => ({ ...prev, [c.key]: t }))}
                      accessibilityLabel="Name der Playlist"
                      placeholder="Meine Playlist"
                      placeholderTextColor={colors.textMuted}
                      selectionColor={colors.accent}
                      maxLength={100}
                      style={[styles.name, styles.nameInput]}
                    />
                  )}
                  <Text style={styles.hint} numberOfLines={1}>
                    {countOf(c)}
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
              lade die ZIP-Datei herunter und wähle sie hier aus. Playlists, gespeicherte Songs und Künstler, denen du folgst, lassen sich übernehmen.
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

const useStyles = themedStyles(({ colors }) => ({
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
  nameInput: { paddingVertical: spacing.xs, paddingHorizontal: 0, borderBottomWidth: 1, borderBottomColor: colors.border },
  footer: { padding: spacing.screen, borderTopWidth: 1, borderTopColor: colors.border },
}));
