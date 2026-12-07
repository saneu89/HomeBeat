import { StyleSheet, TextInput, type TextInputProps } from 'react-native';

import { colors, fonts, radius } from '@/theme/theme';

/** Einheitliches Suchfeld (Such-Tab, Radio-Tab). */
export function SearchField(props: TextInputProps) {
  return (
    <TextInput
      style={styles.input}
      placeholderTextColor={colors.textMuted}
      returnKeyType="search"
      autoCorrect={false}
      autoCapitalize="none"
      selectionColor={colors.accent}
      {...props}
    />
  );
}

const styles = StyleSheet.create({
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg - 1,
    paddingVertical: 11,
    paddingHorizontal: 14,
    color: colors.text,
    fontSize: fonts.size.md,
  },
});
