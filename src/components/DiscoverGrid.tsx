import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { SectionHeader } from '@/components/ui/SectionHeader';
import { visibleSections, type DiscoverSection, type DiscoverTile } from '@/config/discover';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { isContainer } from '@/services/details';
import { loadDiscoverTile, readyPersonalTiles } from '@/services/DiscoverService';
import { toast } from '@/services/toastStore';
import { fonts, radius, sizes, spacing, tileColors } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { countLabel, type UnifiedItem } from '@/types/UnifiedItem';
import { errorText } from '@/utils/errorText';

type Row = { key: string; header: string } | { key: string; tiles: DiscoverTile[] };

const toRows = (section: DiscoverSection, columns: number): Row[] => {
  const rows: Row[] = [{ key: `abschnitt:${section.title}`, header: section.title }];
  for (let i = 0; i < section.tiles.length; i += columns) {
    const tiles = section.tiles.slice(i, i + columns);
    rows.push({ key: tiles[0].id, tiles });
  }
  return rows;
};

const NONE: ReadonlySet<string> = new Set();
const startOfDay = () => new Date().setHours(0, 0, 0, 0);

/** Entdecken-Kacheln im Such-Tab. Die Liste rendert nur sichtbare Zeilen, so laden auch nur sichtbare Kacheln ihre Inhalte. */
export function DiscoverGrid() {
  const styles = useStyles();
  const columns = useTheme().design.smallTiles ? 3 : 2;
  const [day, setDay] = useState(startOfDay);
  const [ready, setReady] = useState(NONE);

  // Bei jedem Öffnen des Tabs: neuer Tag (Saison) oder genug Verlauf für persönliche Kacheln?
  useFocusEffect(
    useCallback(() => {
      let active = true;
      setDay(startOfDay());
      readyPersonalTiles()
        .then((r) => active && setReady(r))
        .catch(() => undefined); // dann eben ohne persönliche Kacheln
      return () => {
        active = false;
      };
    }, []),
  );

  const rows = useMemo(() => visibleSections(new Date(day), ready).flatMap((s) => toRows(s, columns)), [day, ready, columns]);

  return (
    <FlatList
      data={rows}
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
            {Array.from({ length: columns - row.tiles.length }, (_, i) => (
              <View key={i} style={styles.spacer} />
            ))}
          </View>
        )
      }
    />
  );
}

function Tile({ tile }: { tile: DiscoverTile }) {
  const styles = useStyles();
  const [content, setContent] = useState<UnifiedItem[] | 'loading' | 'error'>('loading');
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    let active = true;
    loadDiscoverTile(tile)
      .then((items) => active && setContent(items))
      .catch(() => active && setContent('error'));
    return () => {
      active = false;
    };
  }, [tile]);

  const open = () => router.push({ pathname: '/discover/[id]', params: { id: tile.id } });

  const play = async () => {
    setStarting(true);
    try {
      const items = await loadDiscoverTile(tile);
      setContent(items);
      const songs = items.filter((i) => !isContainer(i));
      if (songs.length > 0) await AudioPlayerService.playItems(songs);
      else open(); // Alben, Hörbücher, Podcasts: erst auswählen
    } catch (e) {
      toast.show(`„${tile.title}“ konnte nicht geladen werden: ${errorText(e)}`, 4000);
    } finally {
      setStarting(false);
    }
  };

  const info = content === 'loading' ? '' : content === 'error' ? 'Nicht geladen' : countLabel(content);
  const playable = !Array.isArray(content) || content.some((i) => !isContainer(i));

  // Öffnen und Abspielen liegen als Geschwister übereinander, damit TalkBack beide Knöpfe einzeln findet.
  return (
    <View style={[styles.tile, { backgroundColor: tileColors[tile.color] }]}>
      <Pressable
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={[tile.title, info].filter(Boolean).join(', ')}
        style={({ pressed }) => [StyleSheet.absoluteFill, pressed && styles.pressed]}
      />
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
        <Text style={styles.title} numberOfLines={2} android_hyphenationFrequency="full">
          {tile.title}
        </Text>
      </View>
      <View style={styles.bottom} pointerEvents="box-none">
        {playable ? (
          <Pressable
            onPress={play}
            disabled={starting}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`${tile.title} abspielen`}
            style={styles.play}>
            {starting ? (
              <ActivityIndicator size="small" color={tileColors.text} />
            ) : (
              <Ionicons name="play" size={sizes.icon - 2} color={tileColors.text} />
            )}
          </Pressable>
        ) : (
          <View />
        )}
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={styles.infoBox}>
          {content === 'loading' ? <ActivityIndicator size="small" color={tileColors.text} /> : <Text style={styles.info} numberOfLines={1}>{info}</Text>}
        </View>
      </View>
    </View>
  );
}

const useStyles = themedStyles(({ design }) => ({
  list: { paddingHorizontal: spacing.screen, paddingTop: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.lg },
  header: { marginTop: spacing.sm, marginBottom: -spacing.md },
  row: { flexDirection: 'row', gap: spacing.lg },
  spacer: { flex: 1 },
  tile: { flex: 1, minHeight: design.smallTiles ? 88 : 108, borderRadius: radius.lg, padding: design.smallTiles ? spacing.md : spacing.lg, justifyContent: 'space-between', overflow: 'hidden' },
  pressed: { backgroundColor: tileColors.overlay },
  title: { color: tileColors.text, fontSize: design.smallTiles ? fonts.size.body : fonts.size.lg, fontWeight: fonts.weight.bold },
  bottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  play: {
    width: sizes.playButton,
    height: sizes.playButton,
    borderRadius: radius.pill,
    backgroundColor: tileColors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoBox: { flexShrink: 1 },
  info: { color: tileColors.text, fontSize: design.smallTiles ? fonts.size.xs : fonts.size.caption, fontWeight: fonts.weight.semibold },
}));
