import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, type ComponentRef } from 'react';
import { Pressable, TextInput, View, type TextInputProps } from 'react-native';

import { fonts, radius } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';

/** Einheitliches Suchfeld für alle Seiten; × leert es und lässt die Tastatur offen. `onMicrophone`: Knopf „Song erkennen“ links neben ×. */
export function SearchField({ onLayout, onMicrophone, ...props }: TextInputProps & { onMicrophone?: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  return (
    <View onLayout={onLayout}>
      <TextInput
        ref={input}
        style={[styles.input, onMicrophone && styles.withMicrophone]}
        placeholderTextColor={colors.textMuted}
        returnKeyType="search"
        autoCorrect={false}
        autoCapitalize="none"
        selectionColor={colors.accent}
        {...props}
      />
      {onMicrophone ? (
        <Pressable
          onPress={onMicrophone}
          accessibilityRole="button"
          accessibilityLabel="Song erkennen"
          style={({ pressed }) => [styles.clear, props.value ? styles.beforeClear : null, pressed && styles.pressed]}>
          <Ionicons name="mic-outline" size={20} color={colors.textMuted} />
        </Pressable>
      ) : null}
      {props.value ? (
        <Pressable
          onPress={() => {
            props.onChangeText?.('');
            input.current?.focus();
          }}
          accessibilityRole="button"
          accessibilityLabel="Eingabe löschen"
          style={({ pressed }) => [styles.clear, pressed && styles.pressed]}>
          <Ionicons name="close-circle" size={18} color={colors.textMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg - 1,
    paddingVertical: 11,
    paddingLeft: 14,
    paddingRight: 44,
    color: colors.text,
    fontSize: fonts.size.md,
  },
  withMicrophone: { paddingRight: 84 },
  clear: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 44, alignItems: 'center', justifyContent: 'center' },
  beforeClear: { right: 40 },
  pressed: { opacity: 0.6 },
}));
