import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';

import { HeartButton } from '@/components/player/PlayerButtons';
import { RadioFilterSheet, RadioSortSheet } from '@/components/RadioSheets';
import { Chip } from '@/components/ui/Chip';
import { SearchField } from '@/components/ui/SearchField';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { RADIO_ORDERS } from '@/config/radio';
import { getFavoriteStations, getRecentStationIds } from '@/database/libraryRepo';
import { stationPager, stationTotal, type StationFilter } from '@/providers/radiobrowser';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { activeFilters, DEFAULT_VIEW, loadRadioView, saveRadioView, type RadioView } from '@/services/radioView';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { stationSubtitle } from '@/utils/format';
import { usePagedList } from '@/utils/usePagedList';

/** Erst suchen, wenn kurz nicht getippt wurde. */
const TYPING_PAUSE_MS = 400;

const STATION_IDS = {
  recent: getRecentStationIds,
  favorites: async () => (await getFavoriteStations()).map((s) => s.id),
};

/** Erst die gespeicherte Ansicht lesen, damit die Liste nicht zweimal lädt. */
export default function RadioScreen() {
  const styles = useStyles();
  const [saved, setSaved] = useState<RadioView | null>(null);
  useEffect(() => {
    loadRadioView().then(setSaved, () => setSaved(DEFAULT_VIEW));
  }, []);
  return saved ? <StationList saved={saved} /> : <View style={styles.container} />;
}

function StationList({ saved }: { saved: RadioView }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [view, setView] = useState(saved);
  const [sheet, setSheet] = useState<'filter' | 'sort' | null>(null);

  const update = (patch: Partial<RadioView>) => {
    const next = { ...view, ...patch };
    setView(next);
    setSheet(null);
    saveRadioView(next).catch(() => undefined); // nicht gespeichert → gilt nur bis zum Neustart
  };

  useEffect(() => {
    const timer = setTimeout(() => setName(text.trim()), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const { order } = view;
  const filter = useMemo<StationFilter>(() => ({ ...view.filter, name }), [view.filter, name]);
  const createPager = useCallback(() => stationPager(filter, order, STATION_IDS), [filter, order]);
  const { items, status, error, pull, restart } = usePagedList(createPager);

  const [total, setTotal] = useState<{ filter: StationFilter; count: number | null } | null>(null);
  useEffect(() => {
    let active = true;
    stationTotal(filter)
      .then((count) => active && setTotal({ filter, count }))
      .catch(() => undefined); // dann zählt die Anzeige die geladenen Sender
    return () => {
      active = false;
    };
  }, [filter]);

  const known = total?.filter === filter ? total.count : null;
  const count =
    status === 'done'
      ? `${items.length.toLocaleString('de-DE')} Sender`
      : items.length === 0
        ? ''
        : known
          ? `rund ${known.toLocaleString('de-DE')} Sender`
          : `${items.length.toLocaleString('de-DE')}+ Sender`;

  const chips = activeFilters(view.filter);

  return (
    <View style={styles.container}>
      <View style={styles.top}>
        <SearchField value={text} onChangeText={setText} placeholder="Sender suchen …" accessibilityLabel="Sender suchen" />
        <View style={styles.buttons}>
          <ToolButton
            icon="funnel-outline"
            label="Filtern"
            badge={chips.length}
            accessibilityLabel={`Filtern, ${chips.length} aktiv`}
            onPress={() => setSheet('filter')}
          />
          <ToolButton
            icon="swap-vertical"
            label={`Sortieren: ${RADIO_ORDERS.find((o) => o.order === order)?.label}`}
            accessibilityLabel={`Sortieren, aktuell ${RADIO_ORDERS.find((o) => o.order === order)?.label}`}
            onPress={() => setSheet('sort')}
          />
        </View>
      </View>
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        windowSize={7}
        onEndReachedThreshold={1}
        onEndReached={() => {
          if (status === 'idle') void pull();
        }}
        refreshing={false}
        onRefresh={restart}
        ListHeaderComponent={
          <View style={styles.header}>
            {chips.length > 0 ? (
              <View style={styles.chips}>
                {chips.map((c) => (
                  <Chip
                    key={c.key}
                    label={`${c.label}  ✕`}
                    accessibilityLabel={`Filter ${c.label} entfernen`}
                    onPress={() => update({ filter: c.without })}
                  />
                ))}
              </View>
            ) : null}
            <SectionHeader title="Live-Radio" right={<Text style={styles.count}>{count}</Text>} />
          </View>
        }
        ListEmptyComponent={
          status === 'error' ? (
            <StateView kind="error" title="Sender konnten nicht geladen werden" message={error ?? ''} onRetry={restart} />
          ) : status === 'done' ? (
            <StateView kind="empty" icon="📻" title="Keine Sender gefunden" message="Anderer Name oder weniger Filter helfen oft." />
          ) : (
            <StateView kind="loading" message="Sender werden geladen …" />
          )
        }
        ListFooterComponent={
          items.length === 0 ? undefined : status === 'loading' ? (
            <ActivityIndicator color={colors.accent} style={styles.footer} accessibilityLabel="Weitere Sender werden geladen" />
          ) : status === 'error' ? (
            <StateView kind="error" title="Weitere Sender konnten nicht geladen werden" message={error ?? ''} onRetry={() => void pull()} />
          ) : undefined
        }
        renderItem={({ item }) => (
          <TrackCard
            title={item.title}
            subtitle={stationSubtitle(item)}
            artworkUrl={item.artworkUrl}
            fallbackIcon="📻"
            meta={
              <View style={styles.meta}>
                <Text style={styles.live}>LIVE</Text>
                <HeartButton item={item} />
              </View>
            }
            onPress={() => AudioPlayerService.playItems([item])}
          />
        )}
      />
      {sheet === 'filter' ? (
        <RadioFilterSheet filter={view.filter} onApply={(f) => update({ filter: f })} onClose={() => setSheet(null)} />
      ) : null}
      {sheet === 'sort' ? <RadioSortSheet order={order} onSelect={(o) => update({ order: o })} onClose={() => setSheet(null)} /> : null}
    </View>
  );
}

function ToolButton({
  icon,
  label,
  badge,
  accessibilityLabel,
  onPress,
}: {
  icon: 'funnel-outline' | 'swap-vertical';
  label: string;
  badge?: number;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [styles.tool, pressed && styles.toolPressed]}>
      <Ionicons name={icon} size={17} color={colors.accentTextSoft} />
      <Text style={styles.toolLabel} numberOfLines={1}>
        {label}
      </Text>
      {badge ? <Text style={styles.badge}>{badge}</Text> : null}
    </Pressable>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  container: { flex: 1, backgroundColor: colors.background },
  top: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, gap: spacing.md },
  buttons: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  tool: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 44,
    paddingHorizontal: spacing.xl,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
  },
  toolPressed: { borderColor: colors.accentBorder, backgroundColor: colors.accentSoft },
  toolLabel: { color: colors.text, fontSize: fonts.size.body, fontWeight: fonts.weight.semibold, flexShrink: 1 },
  badge: {
    minWidth: 18,
    paddingHorizontal: 5,
    borderRadius: radius.pill,
    overflow: 'hidden',
    textAlign: 'center',
    backgroundColor: colors.accent,
    color: colors.onAccent,
    fontSize: fonts.size.sm,
    fontWeight: fonts.weight.bold,
  },
  list: { paddingHorizontal: spacing.screen, paddingTop: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  header: { gap: spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  count: { color: colors.textMuted, fontSize: fonts.size.caption },
  live: { color: colors.accent, fontSize: fonts.size.caption, fontWeight: fonts.weight.semibold },
  footer: { marginVertical: spacing.xl },
}));
