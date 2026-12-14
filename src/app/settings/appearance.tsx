import * as Updates from 'expo-updates';
import { useState } from 'react';
import { DevSettings, Pressable, StyleSheet, Text, View } from 'react-native';

import { Group, Row, SettingsPage, settingsStyles } from '@/components/settings/SettingsKit';
import { PillButton } from '@/components/ui/PillButton';
import { setSetting } from '@/database/settingsRepo';
import { readSettingSync } from '@/database/settingsSync';
import { toast } from '@/services/toastStore';
import { ACCENT_KEY } from '@/theme/applyAccent';
import { ACCENTS, colors, fonts, radius, spacing, type AccentId } from '@/theme/theme';

/** Darstellung: vorerst nur die Akzentfarbe (Plan v9.0, A4); der volle Umfang kommt mit Paket D. */
export default function AppearanceScreen() {
  const [active] = useState(() => (readSettingSync(ACCENT_KEY) as AccentId | null) ?? 'rot');
  const [chosen, setChosen] = useState<AccentId>(active);

  const choose = (id: AccentId) => {
    setChosen(id);
    setSetting(ACCENT_KEY, id).catch((e: unknown) => toast.show(`Speichern fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`, 4000));
  };

  const restart = () => {
    // In der Entwicklungsversion gibt es kein expo-updates – dort lädt der Dev-Server neu.
    if (Updates.isEnabled) Updates.reloadAsync().catch(() => toast.show('Neustart fehlgeschlagen – bitte die App schließen und neu öffnen.', 4000));
    else DevSettings.reload();
  };

  return (
    <SettingsPage title="Darstellung">
      <Group title="Akzentfarbe">
        <Row desc="Farbe für Knöpfe, Hervorhebungen und den Player.">
          <View style={styles.swatches}>
            {ACCENTS.map((a) => {
              const on = a.id === chosen;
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
        {chosen !== active ? (
          <Row>
            <Text style={settingsStyles.desc}>Die neue Farbe gilt nach einem Neustart der App. Eine laufende Wiedergabe kann dabei abbrechen.</Text>
            <PillButton label="App jetzt neu starten" variant="primary" onPress={restart} />
          </Row>
        ) : null}
      </Group>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
  swatch: { alignItems: 'center', gap: spacing.xs, minWidth: 48, minHeight: 48 },
  dot: { width: 36, height: 36, borderRadius: radius.pill, borderWidth: 2, borderColor: colors.transparent },
  dotOn: { borderColor: colors.text },
  label: { color: colors.textMuted, fontSize: fonts.size.xs },
  labelOn: { color: colors.text, fontWeight: fonts.weight.semibold },
});
