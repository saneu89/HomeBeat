import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/ui/Chip';
import { SearchField } from '@/components/ui/SearchField';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { RADIO_COUNTRIES, RADIO_GENRES } from '@/config/radio';
import { getRecentStationIds } from '@/database/libraryRepo';
import { stationPager, stationTotal, type StationFilter, type StationOrder } from '@/providers/radiobrowser';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { colors, fonts, spacing } from '@/theme/theme';
import { usePagedList } from '@/utils/usePagedList';

const ORDERS: { label: string; order: StationOrder }[] = [
  { label: 'A–Z', order: 'name' },
  { label: 'Beliebtheit', order: 'popular' },
  { label: 'Zuletzt gehört', order: 'recent' },
];

/** Erst suchen, wenn kurz nicht getippt wurde. */
const TYPING_PAUSE_MS = 400;

export default function RadioScreen() {
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [country, setCountry] = useState(RADIO_COUNTRIES[0].code);
  const [tag, setTag] = useState('');
  const [order, setOrder] = useState<StationOrder>('name');

  useEffect(() => {
    const timer = setTimeout(() => setName(text.trim()), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const filter = useMemo<StationFilter>(() => ({ name, country, tag }), [name, country, tag]);
  const createPager = useCallback(() => stationPager(filter, order, getRecentStationIds), [filter, order]);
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

  return (
    <View style={styles.container}>
      <View style={styles.top}>
        <SearchField value={text} onChangeText={setText} placeholder="Sender suchen …" accessibilityLabel="Sender suchen" />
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
            <ChipRow
              label="Land"
              options={RADIO_COUNTRIES.map((c) => ({ label: c.label, value: c.code }))}
              value={country}
              onChange={setCountry}
            />
            <ChipRow label="Genre" options={RADIO_GENRES.map((g) => ({ label: g.label, value: g.tag }))} value={tag} onChange={setTag} />
            <ChipRow
              label="Sortierung"
              options={ORDERS.map((o) => ({ label: o.label, value: o.order }))}
              value={order}
              onChange={setOrder}
            />
            <SectionHeader title="Live-Radio" right={<Text style={styles.count}>{count}</Text>} />
          </View>
        }
        ListEmptyComponent={
          status === 'error' ? (
            <StateView kind="error" title="Sender konnten nicht geladen werden" message={error ?? ''} onRetry={restart} />
          ) : status === 'done' ? (
            <StateView kind="empty" icon="📻" title="Keine Sender gefunden" message="Anderer Name, anderes Genre oder „Alle Länder“ hilft oft." />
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
            subtitle={[item.artist, [item.bitrateKbps && `${item.bitrateKbps} kbps`, item.codec].filter(Boolean).join(' ')].filter(Boolean).join(' • ')}
            artworkUrl={item.artworkUrl}
            fallbackIcon="📻"
            meta={<Text style={styles.live}>LIVE</Text>}
            onPress={() => AudioPlayerService.playItems([item])}
          />
        )}
      />
    </View>
  );
}

function ChipRow<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { label: string; value: T }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityLabel={label}
      style={styles.chipScroll}
      contentContainerStyle={styles.chips}>
      {options.map((o) => (
        <Chip key={o.value} label={o.label} active={o.value === value} onPress={() => onChange(o.value)} />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  top: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl },
  list: { paddingHorizontal: spacing.screen, paddingTop: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  header: { gap: spacing.md },
  chipScroll: { marginHorizontal: -spacing.screen },
  chips: { gap: spacing.sm, paddingHorizontal: spacing.screen },
  count: { color: colors.textMuted, fontSize: fonts.size.caption },
  live: { color: colors.accent, fontSize: fonts.size.caption, fontWeight: fonts.weight.semibold },
  footer: { marginVertical: spacing.xl },
});
