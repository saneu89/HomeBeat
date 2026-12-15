import { Image, type ImageProps } from 'expo-image';
import { useEffect, useState, type ReactNode } from 'react';

import { smallCover, usePlaybackSettings } from '@/services/playbackSettings';

/** Adresse des Covers laut Einstellungen: Datensparmodus → kleiner; Offline-Modus → nur, was schon zwischengespeichert ist. */
function useCoverUri(uri: string | undefined): string | undefined {
  const { dataSaver, offlineMode } = usePlaybackSettings();
  const [cached, setCached] = useState<{ uri: string; path?: string }>();
  const web = uri?.startsWith('http') ?? false;
  const wanted = uri && web && dataSaver ? smallCover(uri) : uri;
  const lookup = web && offlineMode ? uri : undefined;

  useEffect(() => {
    if (!lookup) return;
    let active = true;
    (async () => {
      const path = (await Image.getCachePathAsync(lookup)) ?? (await Image.getCachePathAsync(smallCover(lookup)));
      if (active) setCached({ uri: lookup, path: path ? (path.startsWith('file:') ? path : `file://${path}`) : undefined });
    })().catch(() => undefined); // dann eben ohne Cover
    return () => {
      active = false;
    };
  }, [lookup]);

  if (!lookup) return wanted;
  return cached?.uri === lookup ? cached.path : undefined;
}

/** Cover; `fallback`, wenn es keins gibt oder es nicht lädt (bei eigenen Musikdateien zeigt sich das erst beim Laden). */
export function Artwork({ uri: original, fallback = null, ...image }: Omit<ImageProps, 'source' | 'onError'> & { uri?: string; fallback?: ReactNode }) {
  const uri = useCoverUri(original);
  const [broken, setBroken] = useState<string>();
  if (!uri || uri === broken) return fallback;
  return <Image source={{ uri }} contentFit="cover" onError={() => setBroken(uri)} {...image} />;
}
