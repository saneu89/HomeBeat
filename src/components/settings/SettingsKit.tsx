import Ionicons from '@expo/vector-icons/Ionicons';
import { router, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Backdrop } from '@/components/Backdrop';
import { Chip } from '@/components/ui/Chip';
import { fonts, radius, sizes, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';

/** Bausteine aller Einstellungsseiten (Plan v9.0, A4): Seite mit Zurück-Knopf, Gruppen, Zeilen. */

/** `pinned` bleibt beim Blättern oben stehen (Vorschau der Darstellung). */
export function SettingsPage({ title, children, footer, pinned }: { title: string; children: ReactNode; footer?: ReactNode; pinned?: ReactNode }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.container}>
      <Backdrop />
      <View style={[styles.head, { paddingTop: insets.top + spacing.lg }]}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Zurück"
          hitSlop={8}
          style={({ pressed }) => [styles.iconButton, pressed && styles.iconButtonPressed]}>
          <Ionicons name="chevron-back" size={sizes.icon} color={colors.textMuted} />
        </Pressable>
        <Text style={styles.headTitle} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
      </View>
      {pinned}
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + spacing.xxxl }]}>
        {children}
        {footer}
      </ScrollView>
    </View>
  );
}

/** Gruppe mit optionaler Überschrift; Zeilen sind durch Linien getrennt (die erste Linie verdeckt der Rand). */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View>
      {title ? <Text style={styles.groupTitle}>{title}</Text> : null}
      <View style={styles.group}>
        <View style={styles.groupInner}>{children}</View>
      </View>
    </View>
  );
}

/** Freie Zeile: Überschrift, Wert rechts, Erklärung, beliebiger Inhalt darunter. */
export function Row({ label, value, desc, children }: { label?: string; value?: string; desc?: string; children?: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      {label || value ? (
        <View style={styles.rowLine}>
          {label ? <Text style={styles.rowLabel}>{label}</Text> : null}
          {value ? <Text style={styles.rowValue}>{value}</Text> : null}
        </View>
      ) : null}
      {desc ? <Text style={styles.rowDesc}>{desc}</Text> : null}
      {children}
    </View>
  );
}

export function SwitchRow({ label, desc, value, onChange }: { label: string; desc?: string; value: boolean; onChange: (v: boolean) => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={[styles.row, styles.rowLine]}>
      <View style={styles.fill}>
        <Text style={styles.rowLabel}>{label}</Text>
        {desc ? <Text style={styles.rowDesc}>{desc}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.accent, false: colors.border }}
        thumbColor={colors.thumb}
        accessibilityLabel={label}
      />
    </View>
  );
}

export function ChoiceRow<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { label: string; value: T }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.buttonRow}>
        {options.map((o) => (
          <Chip key={String(o.value)} label={o.label} active={o.value === value} onPress={() => onChange(o.value)} />
        ))}
      </View>
    </View>
  );
}

/** Antippbare Zeile; mit `href` öffnet sie eine Seite (Pfeil rechts). */
export function ActionRow({
  label,
  desc,
  icon,
  onPress,
  href,
  disabled,
  danger,
}: {
  label: string;
  desc?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress?: () => void;
  href?: Href;
  disabled?: boolean;
  danger?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      onPress={href ? () => router.push(href) : onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [styles.row, styles.rowLine, pressed && styles.rowPressed, disabled && styles.rowDisabled]}>
      {icon ? <Ionicons name={icon} size={20} color={colors.accentText} /> : null}
      <View style={styles.fill}>
        <Text style={[styles.rowLabel, danger && styles.danger]}>{label}</Text>
        {desc ? <Text style={styles.rowDesc}>{desc}</Text> : null}
      </View>
      {href ? <Ionicons name="chevron-forward" size={18} color={colors.textMuted} /> : null}
    </Pressable>
  );
}

export const useSettingsStyles = themedStyles(({ colors }) => ({
  desc: { color: colors.textMuted, fontSize: 11.5, lineHeight: 16 },
  text: { color: colors.text, fontSize: fonts.size.body, lineHeight: 20 },
  report: { color: colors.textMuted, fontSize: fonts.size.sm, lineHeight: 15 },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  chip: {
    fontSize: fonts.size.sm,
    color: colors.text,
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingVertical: 3,
    paddingHorizontal: spacing.md,
    overflow: 'hidden',
  },
  footer: { color: colors.textMuted, fontSize: fonts.size.sm, textAlign: 'center' },
}));

const useStyles = themedStyles(({ colors }) => ({
  container: { flex: 1, backgroundColor: colors.background },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    paddingHorizontal: spacing.screen,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headTitle: { flex: 1, color: colors.text, fontSize: fonts.size.xl, fontWeight: fonts.weight.heavy },
  iconButton: {
    width: sizes.iconButton,
    height: sizes.iconButton,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButtonPressed: { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder },
  body: { paddingHorizontal: spacing.screen, paddingTop: 14, gap: spacing.xxl },
  groupTitle: {
    fontSize: fonts.size.sm,
    fontWeight: fonts.weight.bold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.accentTextSoft,
    marginBottom: spacing.sm + 2,
  },
  group: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg + 1, overflow: 'hidden' },
  groupInner: { marginTop: -1 },
  row: { paddingVertical: spacing.lg, paddingHorizontal: 14, gap: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  rowPressed: { backgroundColor: colors.cardPressed },
  rowDisabled: { opacity: 0.45 },
  fill: { flex: 1, gap: 2 },
  rowLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.lg },
  rowLabel: { color: colors.text, fontSize: fonts.size.md, fontWeight: fonts.weight.semibold },
  rowValue: { color: colors.accentTextSoft, fontSize: fonts.size.caption, fontWeight: fonts.weight.bold },
  rowDesc: { color: colors.textMuted, fontSize: 11.5, lineHeight: 16 },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  danger: { color: colors.danger },
}));
