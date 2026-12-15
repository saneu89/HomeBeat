import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ColorSheet, type ColorField } from '@/components/settings/ColorSheet';
import { DesignPreview } from '@/components/settings/DesignPreview';
import { DesignWarnings } from '@/components/settings/DesignWarnings';
import { Group, Row, SettingsPage } from '@/components/settings/SettingsKit';
import { useSaveDesign } from '@/components/settings/useSaveDesign';
import { PillButton } from '@/components/ui/PillButton';
import { ACCENT_ROWS, PALETTES, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';

const SURFACES: { field: Exclude<ColorField, 'accent'>; label: string; desc: string }[] = [
  { field: 'background', label: 'Hintergrund', desc: 'Die Fläche hinter allem' },
  { field: 'card', label: 'Karten', desc: 'Listen, Kacheln und Mini-Player' },
  { field: 'text', label: 'Schrift', desc: 'Titel und Überschriften' },
  { field: 'textMuted', label: 'Nebentext', desc: 'Künstler, Dauer und Hinweise' },
];

/** Darstellung → Eigene Farben. */
export default function DesignColorsScreen() {
  const styles = useStyles();
  const { design, colors } = useTheme();
  const save = useSaveDesign();
  const [editing, setEditing] = useState<{ field: ColorField; title: string } | null>(null);

  return (
    <SettingsPage title="Eigene Farben" pinned={<DesignPreview />}>
      <DesignWarnings />
      <Group title="Akzentfarbe">
        <Row desc="Farbe für Knöpfe, Schalter und Hervorhebungen.">
          <View style={styles.palette}>
            {ACCENT_ROWS.map((row) => (
              <View key={row.label} style={styles.column}>
                {row.colors.map((c, i) => (
                  <Pressable
                    key={c}
                    onPress={() => save({ accent: c })}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: c === colors.accent }}
                    accessibilityLabel={`${row.label} ${['hell', 'kräftig', 'dunkel'][i]}`}
                    hitSlop={3}
                    style={[styles.swatch, { backgroundColor: c }, c === colors.accent && styles.swatchOn]}
                  />
                ))}
              </View>
            ))}
          </View>
          <View style={styles.buttons}>
            <PillButton label="Andere Farbe …" onPress={() => setEditing({ field: 'accent', title: 'Akzentfarbe' })} />
            {colors.accent !== PALETTES[design.palette].accent ? (
              <PillButton label="Automatisch" onPress={() => save({ accent: PALETTES[design.palette].accent })} />
            ) : null}
          </View>
        </Row>
      </Group>
      <Group title="Flächen und Schrift">
        {SURFACES.map(({ field, label, desc }) => (
          <Row key={field} label={label} value={design[field] ?? 'Automatisch'} desc={desc}>
            <View style={styles.buttons}>
              <View style={[styles.swatch, { backgroundColor: colors[field] }]} />
              <PillButton label="Ändern" onPress={() => setEditing({ field, title: label })} />
              {design[field] ? <PillButton label="Automatisch" onPress={() => save({ [field]: null })} /> : null}
            </View>
          </Row>
        ))}
      </Group>
      {editing ? (
        <ColorSheet
          {...editing}
          onClose={() => setEditing(null)}
          onApply={(patch) => {
            save(patch);
            setEditing(null);
          }}
        />
      ) : null}
    </SettingsPage>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  palette: { flexDirection: 'row', justifyContent: 'space-between' },
  column: { gap: spacing.md },
  swatch: { width: 30, height: 30, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border },
  swatchOn: { borderWidth: 3, borderColor: colors.text },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
}));
