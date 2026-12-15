import Ionicons from '@expo/vector-icons/Ionicons';
import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';

import { canDownload, percent } from '@/components/ui/DownloadButton';
import { PillButton } from '@/components/ui/PillButton';
import { Sheet } from '@/components/ui/Sheet';
import { getFavoriteTracks, getRecentlyPlayed } from '@/database/libraryRepo';
import {
  addToPlaylist,
  createPlaylist,
  defaultPlaylistName,
  listPlaylists,
  PLAYLIST_ICONS,
  type PlaylistSummary,
} from '@/database/playlistRepo';
import { DownloadService, useDownload } from '@/services/DownloadService';
import { toggleFavoriteItem, useIsFavorite } from '@/services/favoritesStore';
import { toggleFollow, useIsFollowed } from '@/services/followStore';
import { canAddToPlaylist, playlistSheets, usePlaylistSheet } from '@/services/playlistStore';
import { openArtist, openArtistByName } from '@/services/SuggestionService';
import { toast } from '@/services/toastStore';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import type { UnifiedItem } from '@/types/UnifiedItem';
import { pluralize } from '@/utils/format';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Einmal im RootLayout: „+“-Auswahl der Bibliothek, Lang-Drück-Menü, „Zu Playlist hinzufügen“ und „Neue Playlist erstellen“. */
export function PlaylistSheets() {
  const sheet = usePlaylistSheet();
  const menu = sheet?.kind === 'menu' ? sheet.item : null;
  return (
    <>
      <TrackMenuSheet item={menu?.type === 'artist' ? null : menu} />
      <ArtistMenuSheet item={menu?.type === 'artist' ? menu : null} />
      <PlusSheet visible={sheet?.kind === 'plus'} />
      <AddToPlaylistSheet item={sheet?.kind === 'add' ? sheet.item : null} />
      <CreatePlaylistSheet visible={sheet?.kind === 'create'} preselect={sheet?.kind === 'create' ? sheet.preselect : undefined} />
    </>
  );
}

function PlusSheet({ visible }: { visible: boolean }) {
  const styles = useStyles();
  const open = (href: Href) => () => {
    playlistSheets.close();
    router.push(href);
  };
  return (
    <Sheet visible={visible} title="Was möchtest du tun?" onClose={playlistSheets.close} closeButton={false}>
      <View style={styles.list}>
        <Row icon="➕" label="Neue Playlist erstellen" onPress={() => playlistSheets.openCreate()} />
        <Row icon="📥" label="Playlist importieren" onPress={open('/import')} />
        <Row icon="💾" label="App sichern" onPress={open('/settings/library')} />
      </View>
      <PillButton label="Abbrechen" onPress={playlistSheets.close} style={styles.save} />
    </Sheet>
  );
}

function TrackMenuSheet({ item }: { item: UnifiedItem | null }) {
  const styles = useStyles();
  const favorite = useIsFavorite(item?.id);
  const download = useDownload(item?.id);

  const toggleFavorite = async (song: UnifiedItem) => {
    playlistSheets.close();
    try {
      toast.show((await toggleFavoriteItem(song)) ? '❤ Zu Favoriten hinzugefügt' : 'Aus Favoriten entfernt');
    } catch (e) {
      toast.show(`Favorit konnte nicht geändert werden: ${errorText(e)}`, 4000);
    }
  };

  const toggleDownload = async (song: UnifiedItem) => {
    playlistSheets.close();
    try {
      if (!download) {
        await DownloadService.add([song]);
        toast.show('↓ Download gestartet');
      } else if (download.status === 'error') {
        await DownloadService.retry([song.id]);
      } else {
        await DownloadService.remove([song.id]);
        toast.show(download.status === 'done' ? 'Download entfernt' : 'Download abgebrochen');
      }
    } catch (e) {
      toast.show(`Download nicht möglich: ${errorText(e)}`, 4000);
    }
  };

  const toArtist = async (name: string) => {
    playlistSheets.close();
    if (!(await openArtistByName(name))) toast.show(`Keine Künstlerseite zu „${name}“ gefunden.`);
  };

  return (
    <Sheet visible={!!item} title={item?.title ?? ''} onClose={playlistSheets.close}>
      {item ? (
        <View style={styles.list}>
          <Row icon="➕" label="Zu Playlist hinzufügen" onPress={() => playlistSheets.openAdd(item)} />
          <Row icon={favorite ? '♥' : '♡'} label={favorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'} onPress={() => toggleFavorite(item)} />
          {canDownload(item) ? (
            <Row
              icon={!download ? '↓' : download.status === 'done' ? '✓' : download.status === 'error' ? '⚠' : '⏳'}
              label={
                !download
                  ? 'Herunterladen'
                  : download.status === 'done'
                    ? 'Download entfernen'
                    : download.status === 'error'
                      ? 'Download erneut versuchen'
                      : 'Download abbrechen'
              }
              sub={download?.status === 'downloading' ? `${percent(download)} %` : undefined}
              onPress={() => toggleDownload(item)}
            />
          ) : null}
          {item.type === 'track' && item.artist ? (
            <Row icon="🎤" label="Zum Künstler" sub={item.artist} onPress={() => toArtist(item.artist)} />
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}

function ArtistMenuSheet({ item }: { item: UnifiedItem | null }) {
  const styles = useStyles();
  const followed = useIsFollowed(item);
  const run = (action: (artist: UnifiedItem) => unknown) => () => {
    playlistSheets.close();
    if (item) void action(item);
  };
  return (
    <Sheet visible={!!item} title={item?.title ?? ''} onClose={playlistSheets.close}>
      <View style={styles.list}>
        <Row icon={followed ? '✓' : '➕'} label={followed ? 'Nicht mehr folgen' : 'Folgen'} onPress={run(toggleFollow)} />
        <Row icon="🎤" label="Zur Künstlerseite" onPress={run(openArtist)} />
      </View>
    </Sheet>
  );
}

function AddToPlaylistSheet({ item }: { item: UnifiedItem | null }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [playlists, setPlaylists] = useState<PlaylistSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setPlaylists(null);
    setError(null);
    listPlaylists().then(setPlaylists, (e: unknown) => setError(errorText(e)));
  }, [item]);

  const add = async (p: PlaylistSummary) => {
    if (!item) return;
    playlistSheets.close();
    try {
      const added = await addToPlaylist(p.id, [item]);
      playlistSheets.changed();
      toast.show(added ? `➕ Zu „${p.name}“ hinzugefügt` : `Schon in „${p.name}“`);
    } catch (e) {
      toast.show(`Hinzufügen fehlgeschlagen: ${errorText(e)}`, 4000);
    }
  };

  return (
    <Sheet visible={!!item} title="Zu Playlist hinzufügen" onClose={playlistSheets.close}>
      {item ? (
        <Text style={styles.hint} numberOfLines={1}>
          {[item.title, item.artist].filter(Boolean).join(' – ')}
        </Text>
      ) : null}
      <View style={styles.list}>
        <Row icon="➕" label="Neue Playlist …" onPress={() => playlistSheets.openCreate(item ?? undefined)} accent />
        {error ? (
          <Text style={styles.error}>Playlists konnten nicht geladen werden: {error}</Text>
        ) : !playlists ? (
          <ActivityIndicator color={colors.accent} />
        ) : (
          playlists.map((p) => (
            <Row key={p.id} icon={p.icon} label={p.name} sub={pluralize(p.songCount, 'Song', 'Songs')} onPress={() => add(p)} />
          ))
        )}
      </View>
    </Sheet>
  );
}

function Row({ icon, label, sub, onPress, accent }: { icon: string; label: string; sub?: string; onPress: () => void; accent?: boolean }) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[label, sub].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}>
      <Text style={styles.rowIcon}>{icon}</Text>
      <Text style={[styles.itemText, accent && styles.accentText]} numberOfLines={1}>
        {label}
      </Text>
      {sub ? <Text style={styles.hint}>{sub}</Text> : null}
    </Pressable>
  );
}

function CreatePlaylistSheet({ visible, preselect }: { visible: boolean; preselect?: UnifiedItem }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [name, setName] = useState('');
  const [placeholderName, setPlaceholderName] = useState('');
  const [icon, setIcon] = useState<string>(PLAYLIST_ICONS[0]);
  const [songs, setSongs] = useState<UnifiedItem[] | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setName('');
    setIcon(PLAYLIST_ICONS[0]);
    setSongs(null);
    setChecked(new Set(preselect ? [preselect.id] : []));
    defaultPlaylistName().then(setPlaceholderName, () => setPlaceholderName(''));
    // Vorauswahl aus Favoriten und zuletzt gehörten Titeln; Fehler → leere Liste (Auswahl ist freiwillig).
    Promise.all([getFavoriteTracks(30), getRecentlyPlayed(30)])
      .then(([favs, recent]) => [...(preselect ? [preselect] : []), ...favs, ...recent])
      .catch(() => (preselect ? [preselect] : []))
      .then((all) => {
        const seen = new Set<string>();
        setSongs(all.filter((s) => canAddToPlaylist(s) && !seen.has(s.id) && seen.add(s.id)));
      });
  }, [visible, preselect]);

  const toggle = (id: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const save = async () => {
    setSaving(true);
    try {
      const created = await createPlaylist(name, icon, (songs ?? []).filter((s) => checked.has(s.id)));
      playlistSheets.close();
      playlistSheets.changed();
      toast.show(`✅ Playlist „${created.name}“ erstellt`);
    } catch (e) {
      toast.show(`Playlist konnte nicht gespeichert werden: ${errorText(e)}`, 4000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet visible={visible} title="Neue Playlist erstellen" onClose={playlistSheets.close}>
      <View>
        <Text style={styles.label}>Playlist-Name</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="z. B. Sonntagsfrühstück, Urlaub 2026 …"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
          accessibilityLabel="Playlist-Name"
          accessibilityHint={placeholderName ? `Leer lassen für „${placeholderName}“` : undefined}
          returnKeyType="done"
          maxLength={80}
        />
      </View>
      <View>
        <Text style={styles.label}>Symbol</Text>
        <View style={styles.emojiRow}>
          {PLAYLIST_ICONS.map((e) => (
            <Pressable
              key={e}
              onPress={() => setIcon(e)}
              accessibilityRole="button"
              accessibilityLabel={`Symbol ${e}`}
              accessibilityState={{ selected: icon === e }}
              hitSlop={3}
              style={[styles.emojiOpt, icon === e && styles.emojiOptOn]}>
              <Text style={styles.emoji}>{e}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View>
        <Text style={styles.label}>Songs direkt hinzufügen</Text>
        {!songs ? (
          <ActivityIndicator color={colors.accent} />
        ) : songs.length === 0 ? (
          <Text style={styles.hint}>Noch keine Favoriten oder gehörten Songs – du kannst Songs auch später hinzufügen.</Text>
        ) : (
          <View style={styles.list}>
            {songs.map((s) => {
              const on = checked.has(s.id);
              return (
                <Pressable
                  key={s.id}
                  onPress={() => toggle(s.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}>
                  <Text style={styles.itemText} numberOfLines={1}>
                    {[s.title, s.artist].filter(Boolean).join(' – ')}
                  </Text>
                  <Ionicons name={on ? 'checkbox' : 'square-outline'} size={20} color={on ? colors.accent : colors.textMuted} />
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
      <PillButton
        label={saving ? 'Wird gespeichert …' : 'Playlist speichern'}
        variant="primary"
        onPress={save}
        disabled={saving}
        style={styles.save}
      />
    </Sheet>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  label: { color: colors.textMuted, fontSize: fonts.size.caption, fontWeight: fonts.weight.semibold, marginBottom: 5 },
  hint: { color: colors.textMuted, fontSize: fonts.size.sm, lineHeight: 16 },
  error: { color: colors.danger, fontSize: fonts.size.caption },
  input: {
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md + 1,
    paddingVertical: 10,
    paddingHorizontal: spacing.lg,
    color: colors.text,
    fontSize: fonts.size.md,
    minHeight: 44,
  },
  emojiRow: { flexDirection: 'row', gap: spacing.sm + 2 },
  emojiOpt: {
    width: 38,
    height: 38,
    borderRadius: radius.md + 1,
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiOptOn: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  emoji: { fontSize: 18 },
  list: { gap: 7 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: 44,
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md + 1,
    paddingVertical: spacing.md,
    paddingHorizontal: 11,
  },
  itemPressed: { borderColor: colors.accentBorder, backgroundColor: colors.accentSoft },
  itemText: { flex: 1, color: colors.text, fontSize: fonts.size.body },
  accentText: { color: colors.accentTextSoft, fontWeight: fonts.weight.semibold },
  rowIcon: { fontSize: 16 },
  save: { minHeight: 44, justifyContent: 'center' },
}));
