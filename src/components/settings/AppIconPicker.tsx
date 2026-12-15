import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Group, Row } from '@/components/settings/SettingsKit';
import { toast } from '@/services/toastStore';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';

import SystemModule, { type AppIcon } from '../../../modules/system/index';

const ICONS: { name: AppIcon; image: number }[] = [
  { name: 'Standard', image: require('../../../assets/images/icon.png') },
  { name: 'Dunkel', image: require('../../../assets/images/app-icon-dunkel.webp') },
  { name: 'Bunt', image: require('../../../assets/images/app-icon-bunt.webp') },
];

/** Symbol von HomeBeat auf dem Startbildschirm (Plan v9.0, D5); fehlt in APKs vor 0.6.0. */
export function AppIconPicker() {
  const styles = useStyles();
  const [current, setCurrent] = useState(() => SystemModule?.appIcon());
  if (!SystemModule) return null;

  const choose = (name: AppIcon) => {
    if (name === current) return;
    SystemModule!.setAppIcon(name).then(
      () => setCurrent(name),
      (e: unknown) => toast.show(`Symbol ändern fehlgeschlagen: ${errorText(e)}`, 4000),
    );
  };
  return (
    <Group title="App-Symbol">
      <Row desc="Das Symbol kann kurz vom Startbildschirm verschwinden. Manche Handys schließen dabei HomeBeat, und du musst es neu auf den Startbildschirm legen.">
        <View style={styles.icons}>
          {ICONS.map(({ name, image }) => (
            <Pressable
              key={name}
              onPress={() => choose(name)}
              accessibilityRole="radio"
              accessibilityState={{ checked: name === current }}
              accessibilityLabel={`App-Symbol ${name}`}
              style={[styles.item, name === current && styles.itemOn]}>
              <Image source={image} style={styles.image} />
              <Text style={styles.label}>{name}</Text>
            </Pressable>
          ))}
        </View>
      </Row>
    </Group>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  icons: { flexDirection: 'row', gap: spacing.md },
  item: { alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, borderWidth: 2, borderColor: colors.transparent },
  itemOn: { borderColor: colors.accent },
  image: { width: 60, height: 60, borderRadius: radius.lg },
  label: { color: colors.text, fontSize: fonts.size.sm },
}));
