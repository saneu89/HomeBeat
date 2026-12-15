import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { DesignImage } from '@/components/Backdrop';
import { Artwork } from '@/components/ui/Artwork';
import { blurhashColor } from '@/theme/color';
import { coverTint } from '@/theme/theme';
import { useTheme } from '@/theme/ThemeContext';

/** Hauptfarbe je Cover-Adresse; null = nicht ermittelbar. */
const known = new Map<string, string | null>();

function useCoverColor(uri: string | undefined): string | null {
  const [, loaded] = useState<string>();
  useEffect(() => {
    if (!uri || known.has(uri)) return;
    let active = true;
    (async () => blurhashColor((await Image.generateBlurhashAsync(uri, [1, 1])) ?? ''))()
      .catch(() => null)
      .then((color) => {
        known.set(uri, color);
        if (active) loaded(uri);
      });
    return () => {
      active = false;
    };
  }, [uri]);
  return (uri && known.get(uri)) || null;
}

/** Hintergrund im Vollbild-Player laut Darstellung: einfarbig, Farbe aus dem Cover, verschwommenes Cover oder eigenes Bild. */
export function PlayerBackground({ artworkUrl }: { artworkUrl?: string }) {
  const theme = useTheme();
  const { colors, design } = theme;
  const kind = design.playerBackground;
  const color = useCoverColor(kind === 'color' ? artworkUrl : undefined);
  // „Überall“ und „nur Player“ gelten auch hier, solange kein anderer Hintergrund gewählt ist.
  if (design.image && (kind === 'image' || (kind === 'plain' && design.image.where !== 'home'))) return <DesignImage image={design.image} />;
  if (kind === 'color' && color) {
    return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { experimental_backgroundImage: `linear-gradient(to bottom, ${coverTint(theme, color)}, ${colors.background} 75%)` }]} />;
  }
  if (kind === 'blur' && artworkUrl) {
    return (
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Artwork uri={artworkUrl} style={StyleSheet.absoluteFill} blurRadius={25} transition={300} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, opacity: 0.75 }]} />
      </View>
    );
  }
  return null;
}
