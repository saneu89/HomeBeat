import { TextInput, type TextInputProps } from 'react-native';

import { fonts, radius } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';

/** Einheitliches Suchfeld (Such-Tab, Radio-Tab). */
export function SearchField(props: TextInputProps) {
  const { colors } = useTheme();
  const styles = useStyles();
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

const useStyles = themedStyles(({ colors }) => ({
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
}));
