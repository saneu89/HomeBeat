import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { designImageUri } from '@/services/designImage';
import type { BackgroundImage } from '@/theme/design';
import { useTheme } from '@/theme/ThemeContext';

/** Das Bild selbst, unscharf und abgedunkelt (im hellen Modus aufgehellt); füllt den umgebenden View. */
export function DesignImage({ image }: { image: BackgroundImage }) {
  const { colors } = useTheme();
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image
        source={{ uri: designImageUri(image.file) }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        contentPosition={{ left: `${image.x}%`, top: `${image.y}%` }}
        blurRadius={Math.round(image.blur / 4)}
      />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, opacity: image.dim / 100 }]} />
    </View>
  );
}

/** Eigenes Hintergrundbild hinter einer Seite, falls es dort erscheinen soll. Gehört als erstes Kind in die Seite. */
export function Backdrop({ area = 'other' }: { area?: 'home' | 'other' }) {
  const { image } = useTheme().design;
  if (!image || (image.where !== 'all' && image.where !== area)) return null;
  return <DesignImage image={image} />;
}
