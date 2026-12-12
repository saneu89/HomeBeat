import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, PanResponder, ScrollView, StyleSheet, View } from 'react-native';

import { colors, spacing } from '@/theme/theme';
import { moved } from '@/utils/lists';

interface Props<T> {
  items: T[];
  keyOf: (item: T) => string;
  labelOf: (item: T) => string;
  /** `handle` = Griff zum Ziehen, gehört an den rechten Rand der Zeile. */
  renderRow: (item: T, handle: ReactNode) => ReactNode;
  onReorder: (items: T[]) => void;
  header?: ReactNode;
}

/** So nah am Rand (px) scrollt die Liste beim Ziehen mit. */
const EDGE = 80;
const SCROLL_STEP = 7;

/**
 * Liste zum Umsortieren per Griff. Alle Zeilen müssen gleich hoch sein.
 * shortcut: rendert alle Zeilen auf einmal, ab einigen hundert Einträgen eine virtualisierte Liste nehmen.
 */
export function DragList<T>({ items, keyOf, labelOf, renderRow, onReorder, header }: Props<T>) {
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const [dy] = useState(() => new Animated.Value(0));
  const [rowHeight, setRowHeight] = useState(0);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const box = useRef<ComponentRef<typeof View>>(null);
  /** Laufende Geste; als Ref, damit die Griffe während des Ziehens dieselben Funktionen behalten. */
  const gesture = useRef({ from: -1, to: -1, finger: 0, fingerY: 0, offset: 0, startOffset: 0, top: 0, height: 0, content: 0 });
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);
  const latest = useRef({ items, onReorder, rowHeight });
  useEffect(() => {
    latest.current = { items, onReorder, rowHeight };
  });
  useEffect(() => () => clearInterval(timer.current), []);

  const update = useCallback(() => {
    const g = gesture.current;
    const distance = g.finger + g.offset - g.startOffset;
    dy.setValue(distance);
    const steps = Math.round(distance / (latest.current.rowHeight || 1));
    const to = Math.max(0, Math.min(latest.current.items.length - 1, g.from + steps));
    if (to === g.to) return;
    g.to = to;
    setDrag({ from: g.from, to });
  }, [dy]);

  const start = useCallback(
    (index: number) => {
      const g = gesture.current;
      Object.assign(g, { from: index, to: index, finger: 0, fingerY: 0, startOffset: g.offset });
      box.current?.measureInWindow((_x, y, _w, h) => Object.assign(g, { top: y, height: h }));
      dy.setValue(0);
      setDrag({ from: index, to: index });
      clearInterval(timer.current);
      timer.current = setInterval(() => {
        if (!g.fingerY || !g.height) return;
        const step = g.fingerY < g.top + EDGE ? -SCROLL_STEP : g.fingerY > g.top + g.height - EDGE ? SCROLL_STEP : 0;
        const next = Math.max(0, Math.min(Math.max(0, g.content - g.height), g.offset + step));
        if (next === g.offset) return;
        g.offset = next;
        scroll.current?.scrollTo({ y: next, animated: false });
        update();
      }, 16);
    },
    [dy, update],
  );

  const move = useCallback(
    (distance: number, fingerY: number) => {
      gesture.current.finger = distance;
      gesture.current.fingerY = fingerY;
      update();
    },
    [update],
  );

  const end = useCallback(() => {
    clearInterval(timer.current);
    setDrag(null);
    const { from, to } = gesture.current;
    if (from !== to) latest.current.onReorder(moved(latest.current.items, from, to));
  }, []);

  const shift = (i: number) => {
    if (!drag) return 0;
    if (i > drag.from && i <= drag.to) return -rowHeight;
    if (i < drag.from && i >= drag.to) return rowHeight;
    return 0;
  };

  return (
    <View ref={box} style={styles.fill} collapsable={false}>
      <ScrollView
        ref={scroll}
        scrollEnabled={!drag}
        scrollEventThrottle={16}
        onScroll={(e) => {
          // Während des Ziehens führt der eigene Zähler, nicht das verzögerte Scroll-Ereignis.
          if (!drag) gesture.current.offset = e.nativeEvent.contentOffset.y;
        }}
        onContentSizeChange={(_w, h) => {
          gesture.current.content = h;
        }}
        contentContainerStyle={styles.content}>
        {header}
        {items.map((item, i) => (
          <Animated.View
            key={keyOf(item)}
            onLayout={i === 0 ? (e) => setRowHeight(e.nativeEvent.layout.height) : undefined}
            style={[styles.row, { transform: [{ translateY: drag?.from === i ? dy : shift(i) }] }, drag?.from === i && styles.dragged]}>
            {renderRow(
              item,
              <Handle
                index={i}
                label={labelOf(item)}
                onStart={start}
                onMove={move}
                onEnd={end}
                onStep={(to) => {
                  if (to >= 0 && to < items.length) onReorder(moved(items, i, to));
                }}
              />,
            )}
          </Animated.View>
        ))}
      </ScrollView>
    </View>
  );
}

interface HandleProps {
  index: number;
  label: string;
  onStart: (index: number) => void;
  onMove: (distance: number, fingerY: number) => void;
  onEnd: () => void;
  /** Für TalkBack: eine Stelle nach oben oder unten. */
  onStep: (to: number) => void;
}

function Handle({ index, label, onStart, onMove, onEnd, onStep }: HandleProps) {
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => onStart(index),
        onPanResponderMove: (_, s) => onMove(s.dy, s.moveY),
        onPanResponderRelease: onEnd,
        onPanResponderTerminate: onEnd,
      }),
    [index, onStart, onMove, onEnd],
  );
  return (
    <View
      {...pan.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={`${label} verschieben`}
      accessibilityActions={[
        { name: 'increment', label: 'Nach oben' },
        { name: 'decrement', label: 'Nach unten' },
      ]}
      onAccessibilityAction={(e) => onStep(e.nativeEvent.actionName === 'increment' ? index - 1 : index + 1)}
      style={styles.handle}>
      <Ionicons name="reorder-three" size={24} color={colors.textMuted} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl },
  // Abstand innerhalb der Zeile, damit die gemessene Höhe dem Zeilenabstand entspricht.
  row: { paddingBottom: spacing.md },
  dragged: { zIndex: 1, opacity: 0.9 },
  handle: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginVertical: -spacing.sm, marginRight: -spacing.md },
});
