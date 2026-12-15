import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Backdrop } from '@/components/Backdrop';
import { MiniPlayer } from '@/components/player/MiniPlayer';
import { fonts, radius, sizes, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';

/** Unterseite außerhalb der Tabs (z. B. Künstlerseite): Kopf mit Zurück-Knopf, Inhalt, unten der Mini-Player. */
export function DetailScreen({ title, children }: { title: string; children: ReactNode }) {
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
      <View style={styles.body}>{children}</View>
      <View style={{ paddingBottom: insets.bottom }}>
        <MiniPlayer />
      </View>
    </View>
  );
}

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
  body: { flex: 1 },
}));
