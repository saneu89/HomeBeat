import { useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { Artwork } from '@/components/ui/Artwork';
import { Chip } from '@/components/ui/Chip';
import { EmojiIcon } from '@/components/ui/EmojiIcon';
import { PillButton } from '@/components/ui/PillButton';
import { Sheet } from '@/components/ui/Sheet';
import { renamePlaylist, setPlaylistCover, type PlaylistSummary } from '@/database/playlistRepo';
import { playlistImages } from '@/services/designImage';
import { playlistSheets } from '@/services/playlistStore';
import { toast } from '@/services/toastStore';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';
import { cleanIcon, DEFAULT_ICON, isPlaylistIcon, MAX_ICONS, PLAYLIST_ICONS, type CoverKind, type PlaylistCover } from '@/utils/playlistCover';

/** Bild einer Playlist, quadratisch; ohne Bild (oder wenn es nicht lädt) das Symbol. */
export function PlaylistArt({ art, size }: { art: PlaylistSummary['art']; size: number }) {
  const styles = useStyles();
  return (
    <View style={[styles.art, { width: size, height: size }]}>
      <Artwork
        uri={art.uri}
        style={styles.artImage}
        contentFit="cover"
        recyclingKey={art.uri}
        fallback={<EmojiIcon icon={art.icon} box={size} single={Math.round(size * 0.5)} />}
      />
    </View>
  );
}

/**
 * Entwurf eines Playlist-Bilds: Ein gewähltes eigenes Bild liegt sofort als Datei vor. Was am Ende nicht
 * gespeichert wird, löscht `finish` wieder.
 */
export function useCoverDraft() {
  const [cover, setCover] = useState<PlaylistCover>({ kind: 'first', icon: DEFAULT_ICON, image: null });
  const fresh = useRef(new Set<string>());
  return {
    cover,
    setCover,
    reset(next: PlaylistCover) {
      // Übrig aus einem nicht gespeicherten Entwurf.
      for (const name of fresh.current) playlistImages.delete(name);
      fresh.current.clear();
      setCover(next);
    },
    async pickImage() {
      try {
        const name = await playlistImages.pick();
        if (!name) return;
        fresh.current.add(name);
        setCover((c) => ({ ...c, kind: 'image', image: name }));
      } catch (e) {
        toast.show(`Bild konnte nicht übernommen werden: ${errorText(e)}`, 4000);
      }
    },
    /** `kept` = gespeichertes Bild; null = abgebrochen. */
    finish(kept: string | null) {
      for (const name of fresh.current) if (name !== kept) playlistImages.delete(name);
      fresh.current.clear();
    },
  };
}

const KINDS: { label: string; value: CoverKind }[] = [
  { label: 'Erster Song', value: 'first' },
  { label: 'Symbol', value: 'icon' },
  { label: 'Eigenes Bild', value: 'image' },
];

/** Auswahl: Bild des ersten Songs, Symbol (fest oder eigenes Emoji) oder eigenes Bild. */
export function CoverPicker({ draft, firstCover }: { draft: ReturnType<typeof useCoverDraft>; firstCover?: string }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { cover, setCover } = draft;
  const [custom, setCustom] = useState('');
  const customOk = isPlaylistIcon(custom);
  const preview: PlaylistSummary['art'] =
    cover.kind === 'image' && cover.image
      ? { uri: playlistImages.uri(cover.image), icon: DEFAULT_ICON }
      : cover.kind === 'first'
        ? { uri: firstCover, icon: DEFAULT_ICON }
        : { icon: cover.icon };

  return (
    <View style={styles.picker}>
      <Text style={styles.label}>Bild</Text>
      <View style={styles.kindRow}>
        <PlaylistArt art={preview} size={56} />
        <View style={styles.chips}>
          {KINDS.map((k) => (
            <Chip
              key={k.value}
              label={k.label}
              active={cover.kind === k.value}
              onPress={() => (k.value === 'image' && !cover.image ? void draft.pickImage() : setCover((c) => ({ ...c, kind: k.value })))}
            />
          ))}
        </View>
      </View>
      {cover.kind === 'first' ? (
        <Text style={styles.hint}>Das Cover des ersten Songs. Hat er keins, das des nächsten; ohne Cover {DEFAULT_ICON}.</Text>
      ) : null}
      {cover.kind === 'icon' ? (
        <>
          <View style={styles.emojiRow}>
            {PLAYLIST_ICONS.map((e) => (
              <Pressable
                key={e}
                onPress={() => setCover((c) => ({ ...c, icon: e }))}
                accessibilityRole="button"
                accessibilityLabel={`Symbol ${e}`}
                accessibilityState={{ selected: cover.icon === e }}
                hitSlop={3}
                style={[styles.emojiOpt, cover.icon === e && styles.emojiOptOn]}>
                <Text style={styles.emoji}>{e}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.customRow}>
            <TextInput
              value={custom}
              onChangeText={setCustom}
              placeholder={`1 bis ${MAX_ICONS} eigene Emojis`}
              placeholderTextColor={colors.textMuted}
              style={[styles.input, styles.fill]}
              accessibilityLabel="Eigene Emojis"
              maxLength={32}
              returnKeyType="done"
              onSubmitEditing={() => customOk && setCover((c) => ({ ...c, icon: cleanIcon(custom) }))}
            />
            <PillButton label="Übernehmen" onPress={() => setCover((c) => ({ ...c, icon: cleanIcon(custom) }))} disabled={!customOk} style={styles.button} />
          </View>
          {custom.trim() && !customOk ? <Text style={styles.hint}>Bitte 1 bis {MAX_ICONS} Emojis eingeben, ohne Buchstaben oder Zahlen.</Text> : null}
        </>
      ) : null}
      {cover.kind === 'image' ? (
        <PillButton label={cover.image ? 'Anderes Bild wählen' : 'Bild wählen'} onPress={() => void draft.pickImage()} style={styles.button} />
      ) : null}
    </View>
  );
}

/** „Bearbeiten“ auf der Playlist-Seite: Name und Bild. */
export function EditPlaylistSheet({ playlist, visible, onClose }: { playlist: PlaylistSummary; visible: boolean; onClose: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [name, setName] = useState(playlist.name);
  const draft = useCoverDraft();
  const [open, setOpen] = useState(false);
  if (visible !== open) {
    // Beim Öffnen den gespeicherten Stand laden (ohne Effekt, damit nichts kurz falsch aufblitzt).
    setOpen(visible);
    if (visible) {
      setName(playlist.name);
      draft.reset({ kind: playlist.coverKind, icon: playlist.icon, image: playlist.coverImage });
    }
  }

  const close = () => {
    draft.finish(playlist.coverImage);
    onClose();
  };
  const save = async () => {
    const cover = draft.cover.kind === 'image' && !draft.cover.image ? { ...draft.cover, kind: 'first' as const } : draft.cover;
    try {
      if (name.trim() !== playlist.name) await renamePlaylist(playlist.id, name);
      await setPlaylistCover(playlist.id, cover);
      draft.finish(cover.kind === 'image' ? cover.image : null);
      onClose();
      playlistSheets.changed();
      toast.show('✏️ Playlist gespeichert');
    } catch (e) {
      toast.show(`Speichern fehlgeschlagen: ${errorText(e)}`, 4000);
    }
  };

  return (
    <Sheet visible={visible} title="Playlist bearbeiten" onClose={close}>
      <View>
        <Text style={styles.label}>Playlist-Name</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Name"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
          accessibilityLabel="Playlist-Name"
          returnKeyType="done"
          maxLength={80}
        />
      </View>
      <CoverPicker draft={draft} firstCover={playlist.firstCover} />
      <PillButton label="Speichern" variant="primary" onPress={save} disabled={!name.trim()} style={styles.button} />
    </Sheet>
  );
}

const useStyles = themedStyles(({ colors, corner }) => ({
  art: { borderRadius: corner(radius.md), backgroundColor: colors.iconTile, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  artImage: { width: '100%', height: '100%' },
  picker: { gap: spacing.md },
  label: { color: colors.textMuted, fontSize: fonts.size.caption, fontWeight: fonts.weight.semibold },
  hint: { color: colors.textMuted, fontSize: fonts.size.sm, lineHeight: 16 },
  kindRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  chips: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  emojiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm + 2 },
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
  customRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  fill: { flex: 1 },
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
  button: { minHeight: 44, justifyContent: 'center' },
}));
