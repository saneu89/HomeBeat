import { useIsPlaying } from '@rntp/player';
import { useEffect } from 'react';
import { Text, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { Artwork } from '@/components/ui/Artwork';
import { radius, vinyl } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';

/** Eine Umdrehung; ruhiger als echte 33 U/min (1,8 s). */
const TURN_MS = 6000;

/** Großes Cover im Vollbild-Player laut Player-Stil: Cover, rundes Cover oder drehende Schallplatte. */
export function PlayerCover({ uri }: { uri?: string }) {
  const styles = useStyles();
  const { playerStyle } = useTheme().design;
  if (playerStyle === 'platte') return <Vinyl uri={uri} />;
  const shape = [styles.cover, playerStyle === 'rund' && styles.round];
  return (
    <Artwork
      uri={uri}
      style={shape}
      transition={150}
      fallback={
        <View style={[shape, styles.fallback]}>
          <Text style={styles.emoji}>🎵</Text>
        </View>
      }
    />
  );
}

function Vinyl({ uri }: { uri?: string }) {
  const styles = useStyles();
  const turning = useIsPlaying();
  const { reduceMotion } = useTheme();
  const turn = useSharedValue(0);
  const spin = turning && !reduceMotion;

  useEffect(() => {
    if (!spin) return;
    // Von der jetzigen Stelle aus weiterdrehen, nach einer Pause springt die Platte nicht.
    const from = turn.value % 1;
    turn.value = from;
    turn.value = withRepeat(withTiming(from + 1, { duration: TURN_MS, easing: Easing.linear }), -1);
    return () => cancelAnimation(turn);
  }, [spin, turn]);

  const rotation = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 360}deg` }] }));
  return (
    <Animated.View style={[styles.disc, rotation]}>
      {['94%', '86%', '78%', '70%'].map((size) => (
        <View key={size} style={[styles.groove, { width: size as `${number}%`, height: size as `${number}%` }]} />
      ))}
      <Artwork uri={uri} style={styles.label} transition={150} fallback={<View style={[styles.label, styles.fallback]} />} />
      <View style={styles.hole} />
    </Animated.View>
  );
}

const useStyles = themedStyles(({ colors, corner }) => ({
  cover: { width: '100%', aspectRatio: 1, borderRadius: corner(radius.xl + 5), backgroundColor: colors.iconTile, overflow: 'hidden' },
  round: { borderRadius: radius.pill },
  fallback: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  emoji: { fontSize: 72 },
  disc: { width: '100%', aspectRatio: 1, borderRadius: radius.pill, backgroundColor: vinyl.disc, alignItems: 'center', justifyContent: 'center' },
  groove: { position: 'absolute', borderRadius: radius.pill, borderWidth: 1, borderColor: vinyl.groove },
  label: { width: '62%', aspectRatio: 1, borderRadius: radius.pill, backgroundColor: colors.iconTile, overflow: 'hidden' },
  hole: { position: 'absolute', width: 14, height: 14, borderRadius: radius.pill, backgroundColor: vinyl.hole, borderWidth: 3, borderColor: vinyl.disc },
}));
