import { useEffect, useState } from 'react';
import { Platform, Pressable, Text } from 'react-native';

import { DesignPreview } from '@/components/settings/DesignPreview';
import { ChoiceRow, Group, SettingsPage, SwitchRow } from '@/components/settings/SettingsKit';
import { useSaveDesign } from '@/components/settings/useSaveDesign';
import type { Design } from '@/theme/design';
import { FONTS, loadFont } from '@/theme/fontFiles';
import { fontName, fonts, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';

const TEXT_SIZES: { label: string; value: Design['fontSize'] }[] = [
  { label: 'Normal', value: 'normal' },
  { label: 'Groß', value: 'gross' },
  { label: 'Sehr groß', value: 'sehrgross' },
];
const CORNERS: { label: string; value: Design['corners'] }[] = [
  { label: 'Eckig', value: 'eckig' },
  { label: 'Abgerundet', value: 'abgerundet' },
  { label: 'Rund', value: 'rund' },
];
const TABS: { label: string; value: Design['startTab'] }[] = [
  { label: 'Start', value: 'index' },
  { label: 'Suche', value: 'search' },
  { label: 'Radio', value: 'radio' },
  { label: 'Bibliothek', value: 'library' },
  { label: 'Zuletzt geöffnet', value: 'last' },
];
const TILES: { label: string; value: number }[] = [
  { label: 'Groß', value: 0 },
  { label: 'Klein', value: 1 },
];

/** Darstellung → Schrift und Aufbau (D4). */
export default function DesignLayoutScreen() {
  const styles = useStyles();
  const { design, reduceMotion } = useTheme();
  const save = useSaveDesign();
  /** Jede Schrift zeigt ihren Namen in sich selbst, sobald sie geladen ist. */
  const [loaded, setLoaded] = useState<Design['font'][]>([]);
  useEffect(() => {
    let active = true;
    for (const { value } of FONTS) {
      loadFont(value).then(
        () => active && setLoaded((l) => [...l, value]),
        () => undefined, // dann erscheint der Name in der Schrift des Handys
      );
    }
    return () => {
      active = false;
    };
  }, []);

  return (
    <SettingsPage title="Schrift und Aufbau" pinned={<DesignPreview />}>
      <Group title="Schrift">
        {FONTS.map(({ value, label }) => (
          <Pressable
            key={value}
            onPress={() => save({ font: value })}
            accessibilityRole="radio"
            accessibilityState={{ checked: design.font === value }}
            style={({ pressed }) => [styles.font, pressed && styles.fontPressed]}>
            <Text style={[styles.fontLabel, { fontFamily: loaded.includes(value) ? fontName(value, '600') : undefined }]}>{label}</Text>
            <Text style={styles.check}>{design.font === value ? '✓' : ''}</Text>
          </Pressable>
        ))}
        <ChoiceRow label="Schriftgröße" options={TEXT_SIZES} value={design.fontSize} onChange={(fontSize) => save({ fontSize })} />
      </Group>
      <Group title="Listen und Kacheln">
        <SwitchRow label="Kompakte Listen" desc="Kleinere Zeilen, mehr Songs auf einen Blick" value={design.compact} onChange={(compact) => save({ compact })} />
        <ChoiceRow label="Kacheln" options={TILES} value={design.smallTiles ? 1 : 0} onChange={(v) => save({ smallTiles: v === 1 })} />
        <ChoiceRow label="Cover-Ecken" options={CORNERS} value={design.corners} onChange={(corners) => save({ corners })} />
      </Group>
      <Group title="Navigation">
        <ChoiceRow label="Die App öffnet mit" options={TABS} value={design.startTab} onChange={(startTab) => save({ startTab })} />
        <SwitchRow label="Beschriftung der Tab-Leiste" desc="Aus: unten stehen nur die Symbole" value={design.tabLabels} onChange={(tabLabels) => save({ tabLabels })} />
      </Group>
      <Group title="Bewegung">
        <SwitchRow
          label="Weniger Animationen"
          desc={`Seiten wechseln ohne Übergang, die Schallplatte steht still. Ohne eigene Wahl gilt die ${Platform.OS === 'ios' ? 'iPhone-Einstellung „Bewegung reduzieren“' : 'Android-Einstellung „Animationen entfernen“'}.`}
          value={reduceMotion}
          onChange={(on) => save({ reduceMotion: on })}
        />
      </Group>
    </SettingsPage>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  font: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingVertical: spacing.md,
    paddingHorizontal: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  fontPressed: { backgroundColor: colors.cardPressed },
  fontLabel: { color: colors.text, fontSize: fonts.size.lg },
  check: { color: colors.accentText, fontSize: fonts.size.lg, fontWeight: fonts.weight.bold },
}));
