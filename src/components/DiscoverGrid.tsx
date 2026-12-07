import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { SectionHeader } from '@/components/ui/SectionHeader';
import { DISCOVER, type DiscoverTile } from '@/config/discover';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { loadDiscoverTile } from '@/services/DiscoverService';
import { toast } from '@/services/toastStore';
import { colors, fonts, radius, sizes, spacing, tileColors } from '@/theme/theme';
import { pluralize } from '@/utils/format';

type Row = { key: string; header: string } | { key: string; tiles: DiscoverTile[] };

const ROWS: Row[] = DISCOVER.flatMap((section) => {
  const rows: Row[] = [{ key: section.title, header: section.title }];
  for (let i = 0; i < section.tiles.length; i += 2) {
    const tiles = section.tiles.slice(i, i + 2);
    rows.push({ key: tiles[0].id, tiles });
  }
  return rows;
});

/** Entdecken-Kacheln im Such-Tab. Die Liste rendert nur sichtbare Zeilen, so laden auch nur sichtbare Kacheln ihre Inhalte. */
export function DiscoverGrid() {
  return (
    <FlatList
      data={ROWS}
      keyExtractor={(row) => row.key}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      initialNumToRender={6}
      maxToRenderPerBatch={3}
      windowSize={3}
      renderItem={({ item: row }) =>
        'header' in row ? (
          <View style={styles.header}>
            <SectionHeader title={row.header} />
          </View>
        ) : (
          <View style={styles.row}>
            {row.tiles.map((tile) => (
              <Tile key={tile.id} tile={tile} />
            ))}
            {row.tiles.length === 1 ? <View style={styles.spacer} /> : null}
          </View>
        )
      }
    />
  );
}

function Tile({ tile }: { tile: DiscoverTile }) {
  const [count, setCount] = useState<number | 'loading' | 'error'>('loading');
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    let active = true;
    loadDiscoverTile(tile)
      .then((items) => active && setCount(items.length))
      .catch(() => active && setCount('error'));
    return () => {
      active = false;
    };
  }, [tile]);

  const play = async () => {
    setStarting(true);
    try {
      const items = await loadDiscoverTile(tile);
      setCount(items.length);
      await AudioPlayerService.playItems(items);
    } catch (e) {
      toast.show(`„${tile.title}“ konnte nicht geladen werden: ${e instanceof Error ? e.message : String(e)}`, 4000);
    } finally {
      setStarting(false);
    }
  };

  const info = count === 'loading' ? '' : count === 'error' ? 'Nicht geladen' : pluralize(count, 'Titel', 'Titel');

  // Öffnen und Abspielen liegen als Geschwister übereinander, damit TalkBack beide Knöpfe einzeln findet.
  return (
    <View style={[styles.tile, { backgroundColor: tileColors[tile.color] }]}>
      <Pressable
        onPress={() => router.push({ pathname: '/discover/[id]', params: { id: tile.id } })}
        accessibilityRole="button"
        accessibilityLabel={[tile.title, info].filter(Boolean).join(', ')}
        style={({ pressed }) => [StyleSheet.absoluteFill, pressed && styles.pressed]}
      />
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
        <Text style={styles.title} numberOfLines={2}>
          {tile.title}
        </Text>
      </View>
      <View style={styles.bottom} pointerEvents="box-none">
        <Pressable
          onPress={play}
          disabled={starting}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`${tile.title} abspielen`}
          style={styles.play}>
          {starting ? (
            <ActivityIndicator size="small" color={colors.onAccent} />
          ) : (
            <Ionicons name="play" size={sizes.icon - 2} color={colors.onAccent} />
          )}
        </Pressable>
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
          {count === 'loading' ? <ActivityIndicator size="small" color={colors.onAccent} /> : <Text style={styles.info}>{info}</Text>}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: spacing.screen, paddingTop: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.lg },
  header: { marginTop: spacing.sm, marginBottom: -spacing.md },
  row: { flexDirection: 'row', gap: spacing.lg },
  spacer: { flex: 1 },
  tile: { flex: 1, minHeight: 108, borderRadius: radius.lg, padding: spacing.lg, justifyContent: 'space-between', overflow: 'hidden' },
  pressed: { backgroundColor: tileColors.overlay },
  title: { color: colors.onAccent, fontSize: fonts.size.lg, fontWeight: fonts.weight.bold },
  bottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  play: {
    width: sizes.playButton,
    height: sizes.playButton,
    borderRadius: radius.pill,
    backgroundColor: tileColors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { color: colors.onAccent, fontSize: fonts.size.caption, fontWeight: fonts.weight.semibold },
});
