import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';

import { PillButton } from './PillButton';

interface SheetProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  /** ✕ oben rechts (wie die Dialoge in Vorschau v8); der Bestätigen-Dialog hat keins. */
  closeButton?: boolean;
  children: ReactNode;
}

/** Bottom-Sheet aus Vorschau v8: schließt über ✕, Tippen daneben und die Zurück-Taste. */
export function Sheet({ visible, title, onClose, closeButton = true, children }: SheetProps) {
  const styles = useStyles();
  const { reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.root} behavior="padding">
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Schließen" accessibilityRole="button" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.xxl }]} accessibilityViewIsModal>
          <View style={styles.head}>
            <Text style={styles.title} accessibilityRole="header">
              {title}
            </Text>
            {closeButton ? (
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Schließen"
                hitSlop={8}
                style={({ pressed }) => [styles.close, pressed && styles.closePressed]}>
                <Text style={styles.closeText}>✕</Text>
              </Pressable>
            ) : null}
          </View>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" bounces={false}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

interface ConfirmProps {
  visible: boolean;
  title: string;
  message: string;
  okLabel: string;
  /** Standard „Abbrechen“. */
  cancelLabel?: string;
  onOk: () => void;
  onCancel: () => void;
}

/** „Sicher?“-Dialog aus Vorschau v8: Titel, Erklärung, „Abbrechen“ und Bestätigen. */
export function ConfirmDialog({ visible, title, message, okLabel, cancelLabel = 'Abbrechen', onOk, onCancel }: ConfirmProps) {
  const styles = useStyles();
  return (
    <Sheet visible={visible} title={title} onClose={onCancel} closeButton={false}>
      <Text style={styles.confirmText}>{message}</Text>
      <View style={styles.btnRow}>
        <PillButton label={cancelLabel} onPress={onCancel} style={styles.btn} />
        <PillButton label={okLabel} variant="primary" onPress={onOk} style={styles.btn} />
      </View>
    </Sheet>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  root: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.backdrop },
  sheet: {
    maxHeight: '85%',
    backgroundColor: colors.sheet,
    borderTopWidth: 1,
    borderTopColor: colors.accentBorder,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: spacing.xxl,
    paddingHorizontal: spacing.xxl,
    gap: 14,
  },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.lg },
  title: { flex: 1, color: colors.text, fontSize: fonts.size.lg, fontWeight: fonts.weight.bold },
  close: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closePressed: { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder },
  closeText: { color: colors.textMuted, fontSize: fonts.size.body },
  body: { gap: 14 },
  confirmText: { color: colors.textMuted, fontSize: fonts.size.body, lineHeight: 20 },
  btnRow: { flexDirection: 'row', gap: spacing.md },
  btn: { flex: 1, minHeight: 44, justifyContent: 'center' },
}));
