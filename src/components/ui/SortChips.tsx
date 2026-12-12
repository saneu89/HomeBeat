import { StyleSheet, View } from 'react-native';

import { spacing } from '@/theme/theme';

import { Chip } from './Chip';

interface Props<T extends string> {
  orders: readonly { label: string; order: T }[];
  value: T;
  onChange: (order: T) => void;
}

/** Auswahl der Sortierung über einer Liste. */
export function SortChips<T extends string>({ orders, value, onChange }: Props<T>) {
  return (
    <View style={styles.row}>
      {orders.map((o) => (
        <Chip
          key={o.order}
          label={o.label}
          accessibilityLabel={`Sortieren: ${o.label}`}
          active={o.order === value}
          onPress={() => onChange(o.order)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
});
