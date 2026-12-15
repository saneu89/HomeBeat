import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { AppIconPicker } from '@/components/settings/AppIconPicker';
import { DesignPreview } from '@/components/settings/DesignPreview';
import { DesignWarnings } from '@/components/settings/DesignWarnings';
import { ActionRow, ChoiceRow, Group, Row, SettingsPage, SwitchRow } from '@/components/settings/SettingsKit';
import { useSaveDesign } from '@/components/settings/useSaveDesign';
import { PillButton } from '@/components/ui/PillButton';
import { ConfirmDialog } from '@/components/ui/Sheet';
import { deleteDesignImage } from '@/services/designImage';
import { playbackSettings } from '@/services/playbackSettings';
import { toast } from '@/services/toastStore';
import type { Design } from '@/theme/design';
import { fonts, PALETTES, radius, spacing, type PaletteId } from '@/theme/theme';
import { readSystemColors, themedStyles, useTheme, useThemeSettings } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';

const MODES: { label: string; value: Design['mode'] }[] = [
  { label: 'Dunkel', value: 'dark' },
  { label: 'Hell', value: 'light' },
  { label: 'Wie das Handy', value: 'system' },
  { label: 'Nach Uhrzeit', value: 'time' },
];

/** Darstellung (Plan v9.0, Paket D): Themen und Modus; Feineres auf eigenen Seiten. */
export default function AppearanceScreen() {
  const styles = useStyles();
  const { design, dark } = useTheme();
  const { resetDesign } = useThemeSettings();
  const save = useSaveDesign();
  const [resetOpen, setResetOpen] = useState(false);
  const [hasSystemColors] = useState(() => !!readSystemColors());

  const reset = () => {
    setResetOpen(false);
    const { image } = design;
    Promise.all([resetDesign(), playbackSettings.set({ playerView: 'cover' })])
      .then(() => image && deleteDesignImage(image.file))
      .then(() => toast.show('Darstellung zurückgesetzt'))
      .catch((e: unknown) => toast.show(`Zurücksetzen fehlgeschlagen: ${errorText(e)}`, 4000));
  };

  return (
    <SettingsPage title="Darstellung" pinned={<DesignPreview />}>
      <DesignWarnings />
      <Group title="Farbthemen">
        <Row>
          <View style={styles.themes}>
            {(Object.keys(PALETTES) as PaletteId[]).map((id) => {
              const p = PALETTES[id];
              const on = !design.systemColors && design.palette === id && design.accent === p.accent && !design.background && !design.card;
              return (
                <Pressable
                  key={id}
                  // Ein Thema ersetzt auch eigene Farben, sonst passt es nicht zusammen.
                  onPress={() => save({ palette: id, accent: p.accent, background: null, card: null, text: null, textMuted: null })}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`Farbthema ${p.label}`}
                  style={[styles.theme, on && styles.themeOn]}>
                  <View style={[styles.swatch, { backgroundColor: p[dark ? 'dark' : 'light'] }]}>
                    <View style={[styles.dot, { backgroundColor: p.accent }]} />
                  </View>
                  <Text style={[styles.label, on && styles.labelOn]} numberOfLines={1} adjustsFontSizeToFit>
                    {p.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Row>
        {hasSystemColors ? (
          <SwitchRow
            label="Farben vom Handy übernehmen"
            desc="Akzent und Hintergrund passen sich dem Hintergrundbild deines Handys an."
            value={design.systemColors}
            onChange={(systemColors) => save(systemColors ? { systemColors, background: null, card: null, text: null, textMuted: null } : { systemColors })}
          />
        ) : null}
        <ActionRow label="Eigene Farben" desc="Akzent, Hintergrund, Karten und Schrift" href="/settings/design-colors" />
      </Group>

      <Group title="Hell oder dunkel">
        <ChoiceRow label="Modus" options={MODES} value={design.mode} onChange={(mode) => save({ mode })} />
        {design.mode === 'time' ? (
          <>
            <HourRow label="Dunkel ab" value={design.darkFrom} onChange={(darkFrom) => save({ darkFrom })} />
            <HourRow label="Hell ab" value={design.darkTo} onChange={(darkTo) => save({ darkTo })} />
          </>
        ) : null}
        {design.background ? <Row desc="Deine eigene Hintergrundfarbe gilt in jedem Modus. Unter „Eigene Farben“ stellst du sie auf „Automatisch“." /> : null}
        <SwitchRow
          label="Echtes Schwarz"
          desc="Nur im dunklen Modus. Schont den Akku bei Handys mit OLED-Display, weil schwarze Bildpunkte ganz ausgeschaltet sind."
          value={design.amoled}
          onChange={(amoled) => save(amoled ? { amoled, background: null } : { amoled })}
        />
      </Group>

      <AppIconPicker />

      <Group title="Mehr anpassen">
        <ActionRow label="Hintergrundbild" desc="Eigenes Foto hinter der App" href="/settings/design-image" />
        <ActionRow label="Player und Liedtext" desc="Cover, Schallplatte, Hintergrund, Textgröße" href="/settings/design-player" />
        <ActionRow label="Schrift und Aufbau" desc="Schriftart, Größe, Listen, Kacheln, Start-Tab" href="/settings/design-layout" />
        <ActionRow label="Startseite anpassen" desc="Abschnitte ein- oder ausblenden und sortieren" href="/settings/home" />
      </Group>
      <PillButton label="Auf Standard zurücksetzen" onPress={() => setResetOpen(true)} style={styles.reset} />
      <ConfirmDialog
        visible={resetOpen}
        title="Darstellung zurücksetzen?"
        message="Farben, Hintergrundbild, Schrift, Player und Aufbau gehen auf den Standard zurück. Deine Musik und die Startseite bleiben, wie sie sind."
        okLabel="Zurücksetzen"
        onOk={reset}
        onCancel={() => setResetOpen(false)}
      />
    </SettingsPage>
  );
}

function HourRow({ label, value, onChange }: { label: string; value: number; onChange: (hour: number) => void }) {
  const styles = useStyles();
  return (
    <Row label={label} value={`${value} Uhr`}>
      <View style={styles.hours}>
        <PillButton label="Früher" onPress={() => onChange((value + 23) % 24)} />
        <PillButton label="Später" onPress={() => onChange((value + 1) % 24)} />
      </View>
    </Row>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  themes: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  theme: { width: '31%', alignItems: 'center', gap: spacing.xs, padding: spacing.sm, borderRadius: radius.lg, borderWidth: 2, borderColor: colors.transparent },
  themeOn: { borderColor: colors.accent },
  swatch: { width: '100%', height: 48, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 22, height: 22, borderRadius: radius.pill },
  label: { color: colors.textMuted, fontSize: fonts.size.sm },
  labelOn: { color: colors.text, fontWeight: fonts.weight.semibold },
  hours: { flexDirection: 'row', gap: spacing.md },
  reset: { alignSelf: 'center' },
}));
