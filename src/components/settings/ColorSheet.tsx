import { Image } from 'expo-image';
import { useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, Text, TextInput, View } from 'react-native';

import { PillButton } from '@/components/ui/PillButton';
import { Sheet } from '@/components/ui/Sheet';
import { Slider } from '@/components/ui/Slider';
import { fromHsv, parseHex, toHsv } from '@/theme/color';
import type { Design } from '@/theme/design';
import { ACCENT_ROWS, contrastIssues, createTheme, fonts, radius, spacing, SURFACE_SWATCHES } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';

export type ColorField = 'accent' | 'background' | 'card' | 'text' | 'textMuted';

const WHEEL = 200;

interface Props {
  field: ColorField;
  title: string;
  onClose: () => void;
  onApply: (patch: Partial<Design>) => void;
}

/** Farbe wählen: Palette, Farbrad mit Helligkeit oder Hex-Wert. Schwer Lesbares wird gemeldet, bevor es gilt. */
export function ColorSheet({ field, title, onClose, onApply }: Props) {
  const styles = useStyles();
  const theme = useTheme();
  const [color, setColor] = useState(theme.colors[field]);
  const [hex, setHex] = useState(color);
  /** Eigener Stand, weil Schwarz und Grau keinen Farbton haben und der Punkt sonst zurückspränge. */
  const [[h, s, v], setHsv] = useState(() => toHsv(color));

  const choose = (next: string, hsv = toHsv(next)) => {
    setColor(next);
    setHex(next);
    setHsv(hsv);
  };

  const pick = useRef<(x: number, y: number) => void>(undefined);
  pick.current = (x, y) => {
    const [dx, dy] = [x - WHEEL / 2, y - WHEEL / 2];
    const hue = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    const sat = Math.min(1, Math.hypot(dx, dy) / (WHEEL / 2));
    // Von Schwarz aus bliebe jede Wahl schwarz.
    const value = v < 0.05 ? 1 : v;
    choose(fromHsv(hue, sat, value), [hue, sat, value]);
  };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => pick.current?.(e.nativeEvent.locationX, e.nativeEvent.locationY),
        onPanResponderMove: (e) => pick.current?.(e.nativeEvent.locationX, e.nativeEvent.locationY),
      }),
    [],
  );

  // Tiefschwarz und eigene Hintergrundfarbe schließen sich aus.
  const patch: Partial<Design> = field === 'background' ? { background: color, amoled: false } : { [field]: color };
  const draft = createTheme({ ...theme.design, ...patch }, { dark: theme.dark });
  const issues = contrastIssues(draft);
  const dot = { left: WHEEL / 2 + Math.cos((h * Math.PI) / 180) * s * (WHEEL / 2) - 9, top: WHEEL / 2 + Math.sin((h * Math.PI) / 180) * s * (WHEEL / 2) - 9 };
  const rows = field === 'accent' ? ACCENT_ROWS : [0, 8].map((i) => ({ label: '', colors: SURFACE_SWATCHES.slice(i, i + 8) }));

  return (
    <Sheet visible title={title} onClose={onClose}>
      <View style={field === 'accent' ? styles.palette : styles.surfaces}>
        {rows.map((row, i) => (
          <View key={i} style={field === 'accent' ? styles.column : styles.line}>
            {row.colors.map((c) => (
              <Pressable
                key={c}
                onPress={() => choose(c)}
                accessibilityRole="radio"
                accessibilityState={{ checked: c === color }}
                accessibilityLabel={`${row.label} ${c}`.trim()}
                hitSlop={3}
                style={[styles.swatch, { backgroundColor: c }, c === color && styles.swatchOn]}
              />
            ))}
          </View>
        ))}
      </View>

      <View style={styles.wheelRow}>
        <View style={styles.wheel} {...pan.panHandlers} accessible accessibilityLabel="Farbrad. Alternativ den Farbwert unten eintippen.">
          <View pointerEvents="none">
            <Image source={require('@/assets/images/farbrad.webp')} style={styles.wheelImage} />
          </View>
          <View pointerEvents="none" style={[styles.dot, dot, { backgroundColor: color }]} />
        </View>
        <View style={styles.side}>
          <View style={[styles.sample, { backgroundColor: draft.colors.background }]}>
            <View style={[styles.sampleCard, { backgroundColor: draft.colors.card, borderColor: draft.colors.border }]}>
              <Text style={[styles.sampleText, { color: draft.colors.text }]}>Song</Text>
              <Text style={[styles.sampleSub, { color: draft.colors.textMuted }]}>Künstler</Text>
            </View>
            <View style={[styles.sampleBar, { backgroundColor: draft.colors.accent }]} />
          </View>
          <TextInput
            value={hex}
            onChangeText={(t) => {
              setHex(t);
              const parsed = parseHex(t);
              if (parsed) {
                setColor(parsed);
                setHsv(toHsv(parsed));
              }
            }}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={7}
            accessibilityLabel="Farbwert als Hex-Zahl"
            style={[styles.input, !parseHex(hex) && styles.inputBad]}
          />
        </View>
      </View>
      <Slider label="Helligkeit" value={v} max={1} gradient={`linear-gradient(to right, ${fromHsv(h, s, 0)}, ${fromHsv(h, s, 1)})`} onChange={(next) => choose(fromHsv(h, s, next), [h, s, next])} />

      {issues.map((issue) => (
        <View key={issue.message} style={styles.warning}>
          <Text style={styles.warningText}>⚠ {issue.message}</Text>
          <PillButton label={issue.fixLabel} onPress={() => onApply({ ...patch, ...issue.fix })} />
        </View>
      ))}
      <PillButton label={issues.length > 0 ? 'Trotzdem übernehmen' : 'Übernehmen'} variant={issues.length > 0 ? 'default' : 'primary'} onPress={() => onApply(patch)} style={styles.apply} />
    </Sheet>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  palette: { flexDirection: 'row', justifyContent: 'space-between' },
  column: { gap: spacing.md },
  surfaces: { gap: spacing.md },
  line: { flexDirection: 'row', justifyContent: 'space-between' },
  swatch: { width: 30, height: 30, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border },
  swatchOn: { borderWidth: 3, borderColor: colors.text },
  wheelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xl },
  wheel: { width: WHEEL, height: WHEEL },
  wheelImage: { width: WHEEL, height: WHEEL },
  dot: { position: 'absolute', width: 18, height: 18, borderRadius: radius.pill, borderWidth: 3, borderColor: colors.logoTile },
  side: { flex: 1, gap: spacing.lg },
  sample: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.md },
  sampleCard: { borderRadius: radius.sm, borderWidth: 1, padding: spacing.md },
  sampleText: { fontSize: fonts.size.md, fontWeight: fonts.weight.semibold },
  sampleSub: { fontSize: fonts.size.caption },
  sampleBar: { height: 6, borderRadius: radius.pill },
  input: {
    color: colors.text,
    fontSize: fonts.size.md,
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  inputBad: { borderColor: colors.danger },
  warning: { gap: spacing.md, alignItems: 'flex-start' },
  warningText: { color: colors.warning, fontSize: fonts.size.caption },
  apply: { minHeight: 44, justifyContent: 'center' },
}));
