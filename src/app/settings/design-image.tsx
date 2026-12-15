import { useMemo, useRef, useState } from 'react';
import { PanResponder, Text, View } from 'react-native';

import { DesignImage } from '@/components/Backdrop';
import { ActionRow, ChoiceRow, Group, Row, SettingsPage } from '@/components/settings/SettingsKit';
import { useSaveDesign } from '@/components/settings/useSaveDesign';
import { Slider } from '@/components/ui/Slider';
import { deleteDesignImage, pickDesignImage } from '@/services/designImage';
import { toast } from '@/services/toastStore';
import type { BackgroundImage } from '@/theme/design';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';

const PLACES: { label: string; value: BackgroundImage['where'] }[] = [
  { label: 'Überall', value: 'all' },
  { label: 'Nur Startseite', value: 'home' },
  { label: 'Nur Player', value: 'player' },
];

/** Darstellung → Hintergrundbild (D2). */
export default function DesignImageScreen() {
  const styles = useStyles();
  const { image } = useTheme().design;
  const save = useSaveDesign();

  const choose = async () => {
    try {
      const file = await pickDesignImage();
      if (!file) return;
      save({ image: { blur: 20, dim: 70, where: 'all', ...image, file, x: 50, y: 50 } });
      if (image) deleteDesignImage(image.file);
    } catch (e) {
      toast.show(`Das Bild konnte nicht übernommen werden: ${errorText(e)}`, 4000);
    }
  };

  return (
    <SettingsPage title="Hintergrundbild">
      {image ? <Editor image={image} onChange={(patch) => save({ image: { ...image, ...patch } })} /> : null}
      <Group>
        <ActionRow label={image ? 'Anderes Bild wählen' : 'Bild wählen'} desc={image ? undefined : 'Die App legt eine Kopie an, dein Foto bleibt unverändert.'} onPress={() => void choose()} />
        {image ? (
          <ActionRow
            label="Bild entfernen"
            danger
            onPress={() => {
              save({ image: null });
              deleteDesignImage(image.file);
            }}
          />
        ) : null}
        {image ? <Row desc="In die Sicherung kommt das Bild nur bis 3 MB. Ein größeres wählst du auf einem neuen Handy einfach noch einmal." /> : null}
      </Group>
      {image ? <Text style={styles.hint}>Im Player erscheint das Bild, solange dort „Einfarbig“ oder „Eigenes Bild“ gewählt ist.</Text> : null}
    </SettingsPage>
  );
}

function Editor({ image, onChange }: { image: BackgroundImage; onChange: (patch: Partial<BackgroundImage>) => void }) {
  const styles = useStyles();
  /** Beim Ziehen nur hier, gespeichert wird beim Loslassen. */
  const [draft, setDraft] = useState<Partial<BackgroundImage>>({});
  const shown = { ...image, ...draft };
  const latest = useRef({ image, onChange });
  latest.current = { image, onChange };

  const pan = useMemo(() => {
    const at = (dx: number, dy: number) => {
      const clamp = (v: number) => Math.max(0, Math.min(100, v));
      // Bild nach rechts ziehen = weiter links liegender Ausschnitt.
      return { x: clamp(latest.current.image.x - dx / 2), y: clamp(latest.current.image.y - dy / 2) };
    };
    const done = (patch: Partial<BackgroundImage>) => {
      latest.current.onChange(patch);
      setDraft({});
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => setDraft(at(g.dx, g.dy)),
      onPanResponderRelease: (_, g) => done(at(g.dx, g.dy)),
      onPanResponderTerminate: () => setDraft({}),
    });
  }, []);

  const commit = (patch: Partial<BackgroundImage>) => {
    onChange(patch);
    setDraft({});
  };

  return (
    <>
      <View style={styles.frame} {...pan.panHandlers} accessible accessibilityLabel="Vorschau des Hintergrundbilds. Ziehen verschiebt den Ausschnitt.">
        <DesignImage image={shown} />
        <View style={styles.sample} pointerEvents="none">
          <Text style={styles.title}>So liest sich ein Titel</Text>
          <Text style={styles.sub}>Künstler · 3:24</Text>
        </View>
      </View>
      <Text style={styles.hint}>Zum Verschieben des Ausschnitts auf dem Bild ziehen</Text>
      <Group>
        <Row label="Unschärfe" value={`${Math.round(shown.blur)} %`}>
          <Slider label="Unschärfe" value={image.blur} max={100} onChange={(blur) => setDraft({ blur })} onDone={(blur) => commit({ blur: Math.round(blur) })} />
        </Row>
        <Row label="Abdunkeln" value={`${Math.round(shown.dim)} %`} desc={shown.dim < 60 ? 'Bei so wenig sind Texte auf hellen Bildern schwer lesbar.' : 'Im hellen Modus wird das Bild stattdessen aufgehellt.'}>
          <Slider label="Abdunkeln" value={image.dim} max={80} onChange={(dim) => setDraft({ dim })} onDone={(dim) => commit({ dim: Math.round(dim) })} />
        </Row>
        <ChoiceRow label="Wo es erscheint" options={PLACES} value={image.where} onChange={(where) => onChange({ where })} />
      </Group>
    </>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  frame: {
    alignSelf: 'center',
    width: 180,
    aspectRatio: 9 / 19,
    borderRadius: radius.sheet,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.background,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  sample: { padding: spacing.lg },
  title: { color: colors.text, fontSize: fonts.size.md, fontWeight: fonts.weight.semibold },
  sub: { color: colors.textMuted, fontSize: fonts.size.caption },
  hint: { color: colors.textMuted, fontSize: fonts.size.caption, textAlign: 'center' },
}));
