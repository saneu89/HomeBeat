import { Text, View } from 'react-native';

import { Group, Row, SettingsPage } from '@/components/settings/SettingsKit';
import { Chip } from '@/components/ui/Chip';
import { Slider } from '@/components/ui/Slider';
import { applyEqualizer, EQ_BANDS, EQ_MAX_DB, EQ_PRESETS, equalizerGains, type EqPreset } from '@/services/equalizer';
import { playbackSettings, usePlaybackSettings, type PlaybackSettings } from '@/services/playbackSettings';
import { toast } from '@/services/toastStore';
import { fonts, spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';

/** Wiedergabe & Sound → Equalizer: Voreinstellungen oder fünf eigene Regler, sofort hörbar. */
export default function EqualizerScreen() {
  const styles = useStyles();
  const settings = usePlaybackSettings();
  const gains = equalizerGains(settings);

  const set = async (patch: Partial<PlaybackSettings>) => {
    try {
      await playbackSettings.set(patch);
      if (!(await applyEqualizer())) toast.show('Das geht gerade nicht: Dein Handy bietet keinen Equalizer, oder die Musik läuft auf einem anderen Gerät.', 5000);
    } catch (e) {
      toast.show(`Speichern fehlgeschlagen: ${errorText(e)}`, 4000);
    }
  };

  return (
    <SettingsPage title="Equalizer">
      <Group title="Voreinstellungen">
        <Row>
          <View style={styles.chips}>
            {(Object.keys(EQ_PRESETS) as EqPreset[]).map((id) => (
              <Chip key={id} label={EQ_PRESETS[id].label} active={settings.eqPreset === id} onPress={() => void set({ eqPreset: id })} />
            ))}
          </View>
        </Row>
      </Group>
      <Group title="Regler">
        {EQ_BANDS.map((band, i) => {
          const db = gains[i] ?? 0;
          return (
            <Row key={band}>
              <View style={styles.line}>
                <Text style={styles.band}>{band}</Text>
                <Text style={styles.value}>{`${db > 0 ? '+' : ''}${db} dB`}</Text>
              </View>
              <Slider
                label={`${band}, ${db} Dezibel`}
                value={db + EQ_MAX_DB}
                max={2 * EQ_MAX_DB}
                // Ein Regler macht aus jeder Voreinstellung eine eigene.
                onDone={(v) => void set({ eqPreset: 'eigene', eqGains: EQ_BANDS.map((_, n) => (n === i ? Math.round(v) - EQ_MAX_DB : (gains[n] ?? 0))) })}
              />
            </Row>
          );
        })}
        <Row desc="Links leiser, rechts lauter, in der Mitte unverändert. Oben stehen die tiefen Töne, unten die hohen. Gilt für die Wiedergabe auf dem Handy und verbundenen Kopfhörern, nicht für Geräte im WLAN. Klingt es verzerrt, stell die Regler etwas zurück." />
      </Group>
    </SettingsPage>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  line: { flexDirection: 'row', justifyContent: 'space-between' },
  band: { color: colors.text, fontSize: fonts.size.body, fontWeight: fonts.weight.semibold },
  value: { color: colors.accentTextSoft, fontSize: fonts.size.caption, fontWeight: fonts.weight.bold },
}));
