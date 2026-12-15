import { Text, View } from 'react-native';

import { ActionRow, ChoiceRow, Group, Row, SettingsPage } from '@/components/settings/SettingsKit';
import { useSaveDesign } from '@/components/settings/useSaveDesign';
import { PlayerBackground } from '@/components/player/PlayerBackground';
import { PlayerCover } from '@/components/player/PlayerCover';
import { playbackSettings, usePlaybackSettings, type PlaybackSettings } from '@/services/playbackSettings';
import { currentEntry, usePlayerState } from '@/services/playerStore';
import { toast } from '@/services/toastStore';
import type { Design } from '@/theme/design';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';

const STYLES: { label: string; value: Design['playerStyle'] }[] = [
  { label: 'Großes Cover', value: 'cover' },
  { label: 'Rundes Cover', value: 'rund' },
  { label: 'Schallplatte', value: 'platte' },
];
const BACKGROUNDS: { label: string; value: Design['playerBackground'] }[] = [
  { label: 'Einfarbig', value: 'plain' },
  { label: 'Farbe aus dem Cover', value: 'color' },
  { label: 'Verschwommenes Cover', value: 'blur' },
  { label: 'Eigenes Bild', value: 'image' },
];
const VIEWS: { label: string; value: PlaybackSettings['playerView'] }[] = [
  { label: 'Cover', value: 'cover' },
  { label: 'Liedtext', value: 'lyrics' },
];
const SIZES: { label: string; value: Design['lyricsSize'] }[] = [
  { label: 'Klein', value: 'klein' },
  { label: 'Normal', value: 'normal' },
  { label: 'Groß', value: 'gross' },
  { label: 'Sehr groß', value: 'sehrgross' },
];
const ALIGN: { label: string; value: Design['lyricsAlign'] }[] = [
  { label: 'Links', value: 'left' },
  { label: 'Mittig', value: 'center' },
];

/** Darstellung → Player und Liedtext (D3). */
export default function DesignPlayerScreen() {
  const styles = useStyles();
  const { design } = useTheme();
  const save = useSaveDesign();
  const { playerView } = usePlaybackSettings();
  const item = usePlayerState((s) => currentEntry(s))?.item;
  const setView = (view: PlaybackSettings['playerView']) =>
    playbackSettings.set({ playerView: view }).catch((e: unknown) => toast.show(`Speichern fehlgeschlagen: ${errorText(e)}`, 4000));

  return (
    <SettingsPage
      title="Player und Liedtext"
      pinned={
        <View style={styles.preview} accessible accessibilityLabel="Vorschau des Players">
          <PlayerBackground artworkUrl={item?.artworkUrl} />
          <View style={styles.cover}>
            <PlayerCover uri={item?.artworkUrl} />
          </View>
          <View style={styles.texts}>
            <Text style={styles.title} numberOfLines={1}>
              {item?.title ?? 'Dein Song'}
            </Text>
            <Text style={styles.sub} numberOfLines={1}>
              {item?.artist ?? 'Künstler'}
            </Text>
            <Text style={styles.lyric}>So sieht der{'\n'}Liedtext aus</Text>
          </View>
        </View>
      }>
      <Group title="Player">
        <ChoiceRow label="Stil" options={STYLES} value={design.playerStyle} onChange={(playerStyle) => save({ playerStyle })} />
        {design.playerStyle === 'platte' ? <Row desc="Die Platte dreht sich, solange Musik läuft." /> : null}
        <ChoiceRow label="Hintergrund" options={BACKGROUNDS} value={design.playerBackground} onChange={(playerBackground) => save({ playerBackground })} />
        {design.playerBackground === 'image' && !design.image ? <ActionRow label="Bild wählen" desc="Noch kein eigenes Bild ausgewählt" href="/settings/design-image" /> : null}
        {item ? null : <Row desc="Spiel einen Song ab, dann zeigt die Vorschau sein Cover." />}
      </Group>
      <Group title="Liedtext">
        <ChoiceRow label="Im Player anzeigen" options={VIEWS} value={playerView} onChange={setView} />
        <Row desc="Mit „Liedtext“ läuft der Text anstelle des großen Covers. Gibt es zu einem Song keinen, bleibt das Cover." />
        <ChoiceRow label="Schriftgröße" options={SIZES} value={design.lyricsSize} onChange={(lyricsSize) => save({ lyricsSize })} />
        <ChoiceRow label="Ausrichtung" options={ALIGN} value={design.lyricsAlign} onChange={(lyricsAlign) => save({ lyricsAlign })} />
      </Group>
    </SettingsPage>
  );
}

const useStyles = themedStyles(({ colors, design, lyricsScale }) => ({
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xl,
    margin: spacing.screen,
    marginBottom: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.background,
    overflow: 'hidden',
  },
  cover: { width: 120 },
  texts: { flex: 1, gap: spacing.xs },
  title: { color: colors.text, fontSize: fonts.size.lg, fontWeight: fonts.weight.bold },
  sub: { color: colors.textMuted, fontSize: fonts.size.caption },
  lyric: { color: colors.accentText, fontSize: fonts.size.lg * lyricsScale, lineHeight: 24 * lyricsScale, fontWeight: fonts.weight.semibold, textAlign: design.lyricsAlign },
}));
