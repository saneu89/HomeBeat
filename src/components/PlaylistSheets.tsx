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
  type PlaylistSummary,
} from '@/database/playlistRepo';
import { CoverPicker, PlaylistArt, useCoverDraft } from '@/components/PlaylistCover';
import { DEFAULT_ICON } from '@/utils/playlistCover';
import { DownloadService, useDownload } from '@/services/DownloadService';
import type { HomeRemoval } from '@/services/HomeService';
import { toggleFavoriteItem, useIsFavorite } from '@/services/favoritesStore';
import { toggleFollow, useIsFollowed } from '@/services/followStore';
import { canAddToPlaylist, playlistSheets, usePlaylistSheet } from '@/services/playlistStore';
import { openArtist, openArtistByName } from '@/services/SuggestionService';
import { toast } from '@/services/toastStore';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import type { UnifiedItem } from '@/types/UnifiedItem';
import { errorText } from '@/utils/errorText';
import { pluralize } from '@/utils/format';

/** Einmal im RootLayout: „+“-Auswahl der Bibliothek, Lang-Drück-Menü, „Zu Playlist hinzufügen“ und „Neue Playlist erstellen“. */
export function PlaylistSheets() {
  const sheet = usePlaylistSheet();
  const menu = sheet?.kind === 'menu' ? sheet.item : null;
  const remove = sheet?.kind === 'menu' ? sheet.remove : undefined;
  const kind = !menu ? null : menu.type === 'artist' ? 'artist' : canAddToPlaylist(menu) ? 'track' : 'other';
  return (
    <>
      <TrackMenuSheet item={kind === 'track' ? menu : null} remove={remove} />
      <ArtistMenuSheet item={kind === 'artist' ? menu : null} remove={remove} />
      <RemoveMenuSheet item={kind === 'other' ? menu : null} remove={remove} />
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

/** „Aus ‚Weiterhören‘ entfernen“ bzw. „Aus ‚Kürzlich gehört‘ entfernen“ (Startseite). */
function RemoveRow({ remove }: { remove?: HomeRemoval }) {
  if (!remove) return null;
  const run = async () => {
    playlistSheets.close();
    try {
      await remove.run();
      toast.show(`Aus „${remove.section}“ entfernt`);
    } catch (e) {
      toast.show(`Entfernen fehlgeschlagen: ${errorText(e)}`, 4000);
    }
  };
  return <Row icon="✕" label={`Aus „${remove.section}“ entfernen`} onPress={run} />;
}

/** Alben, Playlists, Sender usw. auf der Startseite: haben sonst kein Menü. */
function RemoveMenuSheet({ item, remove }: { item: UnifiedItem | null; remove?: HomeRemoval }) {
  const styles = useStyles();
  return (
    <Sheet visible={!!item && !!remove} title={item?.title ?? ''} onClose={playlistSheets.close}>
      <View style={styles.list}>
        <RemoveRow remove={remove} />
      </View>
    </Sheet>
  );
}

function TrackMenuSheet({ item, remove }: { item: UnifiedItem | null; remove?: HomeRemoval }) {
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
          <RemoveRow remove={remove} />
        </View>
      ) : null}
    </Sheet>
  );
}

function ArtistMenuSheet({ item, remove }: { item: UnifiedItem | null; remove?: HomeRemoval }) {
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
        <RemoveRow remove={remove} />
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
            <Row key={p.id} icon={p.art} label={p.name} sub={pluralize(p.songCount, 'Song', 'Songs')} onPress={() => add(p)} />
          ))
        )}
      </View>
    </Sheet>
  );
}

function Row({
  icon,
  label,
  sub,
  onPress,
  accent,
}: {
  icon: string | PlaylistSummary['art'];
  label: string;
  sub?: string;
  onPress: () => void;
  accent?: boolean;
}) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[label, sub].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}>
      {typeof icon === 'string' ? <Text style={styles.rowIcon}>{icon}</Text> : <PlaylistArt art={icon} size={28} />}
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
  const draft = useCoverDraft();
  const [songs, setSongs] = useState<UnifiedItem[] | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setName('');
    draft.reset({ kind: 'first', icon: DEFAULT_ICON, image: null });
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
      const cover = draft.cover.kind === 'image' && !draft.cover.image ? { ...draft.cover, kind: 'first' as const } : draft.cover;
      const created = await createPlaylist(name, cover.icon, (songs ?? []).filter((s) => checked.has(s.id)), cover);
      draft.finish(cover.kind === 'image' ? cover.image : null);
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
    <Sheet
      visible={visible}
      title="Neue Playlist erstellen"
      onClose={() => {
        draft.finish(null);
        playlistSheets.close();
      }}>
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
      <CoverPicker draft={draft} firstCover={songs?.find((x) => checked.has(x.id) && x.artworkUrl)?.artworkUrl} />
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
