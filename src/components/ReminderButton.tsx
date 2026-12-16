import Ionicons from '@expo/vector-icons/Ionicons';
import { Platform, Pressable, type StyleProp, type ViewStyle } from 'react-native';

import type { Release } from '@/services/home';
import { toggleReminder, useHasReminder } from '@/services/notifications';
import { useTheme } from '@/theme/ThemeContext';

/** Glocke an angekündigten Veröffentlichungen: Mitteilung am Erscheinungstag um 9 Uhr. */
export function ReminderButton({ release, style }: { release: Release; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  const on = useHasReminder(release);
  if (Platform.OS === 'ios') return null; // keine Mitteilungen auf dem iPhone
  return (
    <Pressable
      onPress={() => void toggleReminder(release)}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={on ? `Erinnerung an ${release.item.title} entfernen` : `An ${release.item.title} erinnern`}
      hitSlop={10}
      style={style}>
      <Ionicons name={on ? 'notifications' : 'notifications-outline'} size={20} color={on ? colors.accentText : colors.textMuted} />
    </Pressable>
  );
}
