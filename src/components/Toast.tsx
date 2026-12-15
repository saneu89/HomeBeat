import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { toast, useToastMessage } from '@/services/toastStore';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';

/** Kurzer Hinweis oben auf dem Bildschirm (wie in Vorschau v8). */
export function Toast() {
  const styles = useStyles();
  const message = useToastMessage();
  const insets = useSafeAreaInsets();
  if (!message) return null;
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { top: insets.top + 56 }]} accessibilityLiveRegion="polite">
      <View key={message.id} pointerEvents={message.action ? 'auto' : 'none'} style={styles.toast}>
        <Text style={styles.text} numberOfLines={2}>
          {message.text}
        </Text>
        {message.action ? (
          <Pressable
            onPress={() => {
              toast.hide();
              message.action?.onPress();
            }}
            accessibilityRole="button"
            hitSlop={12}>
            <Text style={styles.action}>{message.action.label}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = themedStyles(({ colors, shadows }) => ({
  wrap: { position: 'absolute', left: spacing.xl, right: spacing.xl, alignItems: 'center', zIndex: 100 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    backgroundColor: colors.toast,
    borderWidth: 1,
    borderColor: colors.accent,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    ...shadows.card,
  },
  text: { color: colors.toastText, fontSize: fonts.size.caption, fontWeight: fonts.weight.semibold, textAlign: 'center', flexShrink: 1 },
  action: { color: colors.accentText, fontSize: fonts.size.caption, fontWeight: fonts.weight.heavy },
}));
