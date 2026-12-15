import { Pressable, Text, View } from 'react-native';

import { Group, Row, SettingsPage } from '@/components/settings/SettingsKit';
import { toast } from '@/services/toastStore';
import { ACCENTS, fonts, radius, spacing, type AccentId } from '@/theme/theme';
import { themedStyles, useThemeSettings } from '@/theme/ThemeContext';

/** Darstellung: vorerst nur die Akzentfarbe (Plan v9.0, A4), wirkt sofort; der volle Umfang kommt mit Paket D. */
export default function AppearanceScreen() {
  const styles = useStyles();
  const { theme, setAccent } = useThemeSettings();

  const choose = (id: AccentId) =>
    setAccent(id).catch((e: unknown) => toast.show(`Speichern fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`, 4000));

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
