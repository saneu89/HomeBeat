import { Pressable, Text, View } from 'react-native';

import { ActionRow, ChoiceRow, Group, Row, SettingsPage } from '@/components/settings/SettingsKit';
import { playbackSettings, usePlaybackSettings, type PlaybackSettings } from '@/services/playbackSettings';
import { toast } from '@/services/toastStore';
import { ACCENTS, fonts, radius, spacing, type AccentId } from '@/theme/theme';
import { themedStyles, useThemeSettings } from '@/theme/ThemeContext';

const VIEWS: { label: string; value: PlaybackSettings['playerView'] }[] = [
  { label: 'Cover', value: 'cover' },
  { label: 'Liedtext', value: 'lyrics' },
];

/** Darstellung: Akzentfarbe, Startseite und Player; der volle Umfang kommt mit Paket D. */
export default function AppearanceScreen() {
  const styles = useStyles();
  const { theme, setAccent } = useThemeSettings();

  const { playerView } = usePlaybackSettings();

  const failed = (e: unknown) => toast.show(`Speichern fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`, 4000);
  const choose = (id: AccentId) => setAccent(id).catch(failed);
  const setPlayerView = (view: PlaybackSettings['playerView']) => playbackSettings.set({ playerView: view }).catch(failed);

  return (
    <SettingsPage title="Darstellung">
      <Group title="Akzentfarbe">
        <Row desc="Farbe für Knöpfe, Hervorhebungen und den Player.">
          <View style={styles.swatches}>
            {ACCENTS.map((a) => {
              const on = a.id === theme.accentId;
              return (
                <Pressable
                  key={a.id}
                  onPress={() => choose(a.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={a.label}
                  style={styles.swatch}>
                  <View style={[styles.dot, { backgroundColor: a.color }, on && styles.dotOn]} />
                  <Text style={[styles.label, on && styles.labelOn]}>{a.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </Row>
      </Group>
      <Group title="Startseite">
        <ActionRow label="Startseite anpassen" desc="Abschnitte ein- oder ausblenden und sortieren" href="/settings/home" />
      </Group>
      <Group title="Player">
        <ChoiceRow label="Im Player anzeigen" options={VIEWS} value={playerView} onChange={setPlayerView} />
        <Row desc="Mit „Liedtext“ läuft der Text anstelle des großen Covers. Gibt es zu einem Song keinen, bleibt das Cover." />
      </Group>
    </SettingsPage>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
  swatch: { alignItems: 'center', gap: spacing.xs, minWidth: 48, minHeight: 48 },
  dot: { width: 36, height: 36, borderRadius: radius.pill, borderWidth: 2, borderColor: colors.transparent },
  dotOn: { borderColor: colors.text },
  label: { color: colors.textMuted, fontSize: fonts.size.xs },
  labelOn: { color: colors.text, fontWeight: fonts.weight.semibold },
}));
