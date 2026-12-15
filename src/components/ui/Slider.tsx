import { useMemo, useRef, useState } from 'react';
import { PanResponder, View, type ViewStyle } from 'react-native';

import { radius } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';

interface Props {
  label: string;
  value: number;
  max: number;
  /** Beim Ziehen. */
  onChange?: (value: number) => void;
  /** Beim Loslassen. */
  onDone?: (value: number) => void;
  /** Verlauf statt Füllung (Helligkeit im Farbrad). */
  gradient?: string;
}

/** Schieberegler von 0 bis `max`, Tippen und Ziehen. */
export function Slider({ label, value, max, onChange, onDone, gradient }: Props) {
  const styles = useStyles();
  const [drag, setDrag] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const latest = useRef({ width, max, onChange, onDone });
  latest.current = { width, max, onChange, onDone };

  const pan = useMemo(() => {
    const at = (x: number) => Math.max(0, Math.min(1, x / (latest.current.width || 1))) * latest.current.max;
    const move = (x: number) => {
      setDrag(at(x));
      latest.current.onChange?.(at(x));
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => move(e.nativeEvent.locationX),
      onPanResponderMove: (e) => move(e.nativeEvent.locationX),
      onPanResponderRelease: (e) => {
        setDrag(null);
        latest.current.onDone?.(at(e.nativeEvent.locationX));
      },
      onPanResponderTerminate: () => setDrag(null),
    });
  }, []);

  const step = (by: number) => {
    const next = Math.max(0, Math.min(max, value + by * max));
    onChange?.(next);
    onDone?.(next);
  };
  const share = (drag ?? value) / max;
  return (
    <View
      style={styles.touch}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      {...pan.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1)}>
      <View pointerEvents="none" style={[styles.track, gradient ? ({ experimental_backgroundImage: gradient } as ViewStyle) : null]}>
        {gradient ? null : <View style={[styles.fill, { width: `${share * 100}%` }]} />}
      </View>
      <View pointerEvents="none" style={[styles.thumb, { left: Math.max(0, Math.min(width - 20, share * width - 10)) }]} />
    </View>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  touch: { height: 36, justifyContent: 'center' },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: colors.track, overflow: 'hidden' },
  fill: { height: 8, backgroundColor: colors.accent },
  thumb: { position: 'absolute', top: 8, width: 20, height: 20, borderRadius: radius.pill, backgroundColor: colors.thumb, borderWidth: 2, borderColor: colors.accent },
}));
