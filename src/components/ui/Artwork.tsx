import { Image, type ImageProps } from 'expo-image';
import { useState, type ReactNode } from 'react';

/** Cover; `fallback`, wenn es keins gibt oder es nicht lädt (bei eigenen Musikdateien zeigt sich das erst beim Laden). */
export function Artwork({ uri, fallback, ...image }: Omit<ImageProps, 'source' | 'onError'> & { uri?: string; fallback: ReactNode }) {
  const [broken, setBroken] = useState<string>();
  if (!uri || uri === broken) return fallback;
  return <Image source={{ uri }} contentFit="cover" onError={() => setBroken(uri)} {...image} />;
}
