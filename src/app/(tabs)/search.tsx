import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, FlatList, Keyboard, Pressable, ScrollView, Text, View } from 'react-native';

import { DiscoverGrid } from '@/components/DiscoverGrid';
import { RecentSearches } from '@/components/RecentSearches';
import { SuggestionDropdown } from '@/components/SuggestionDropdown';
import { Chip } from '@/components/ui/Chip';
import { SearchField } from '@/components/ui/SearchField';
import { StateView } from '@/components/ui/StateView';
import { TopHitCard } from '@/components/ui/TopHitCard';
import { TrackCard } from '@/components/ui/TrackCard';
import { songRecognitionAvailable } from '@/providers/shazam';
import { addRecentSearch, clearRecentSearches, deleteRecentSearch, listRecentSearches, type RecentSearch } from '@/database/searchRepo';
import { searchAll } from '@/services/AggregatorService';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { isContainer, openDetail } from '@/services/details';
import { normalizeQuery } from '@/services/matching';
import { longPressMenu } from '@/services/playlistStore';
import { privateSession } from '@/services/privacy';
import type { RankedResults } from '@/services/searchRanking';
import { getSuggestions, openArtistByName } from '@/services/SuggestionService';
import type { Suggestion } from '@/services/suggestions';
import { fonts, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { SOURCE_BADGE, TYPE_ICON, TYPE_LABEL, type ItemType, type UnifiedItem } from '@/types/UnifiedItem';
import { formatDuration } from '@/utils/format';

type SearchState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; ranked: RankedResults; all: UnifiedItem[]; pending: number }
  | { kind: 'error'; message: string };

/** Such-Filter nach Inhaltsart (Vorschau v8); undefined = alle. */
const FILTERS: { label: string; types?: ItemType[] }[] = [
  { label: 'Alle' },
  { label: 'Songs', types: ['track'] },
  { label: 'Künstler', types: ['artist'] },
  { label: 'Alben', types: ['album'] },
  { label: 'Playlists', types: ['playlist'] },
  { label: 'DJ-Sets & Live', types: ['mix'] },
  { label: 'Hörbücher', types: ['audiobook'] },
  { label: 'Podcasts', types: ['podcast', 'podcast_episode'] },
];

/** Vorschläge ab dem 2. Buchstaben, nach kurzer Pause beim Tippen. */
const SUGGEST_MIN_CHARS = 2;
const SUGGEST_DELAY_MS = 250;

/** Letzte Suchen: der angetippte Eintrag oder der abgeschickte Text, nie nur Getipptes. Nichts in der privaten Sitzung. */
function remember(search: string | UnifiedItem) {
  if (!privateSession.get()) addRecentSearch(search).catch(() => undefined);
}

export default function SearchScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const [query, setQuery] = useState('');
  /** Wonach die angezeigten Ergebnisse suchen; das Feld selbst ist dann schon wieder leer. */
  const [searched, setSearched] = useState('');
  const [filter, setFilter] = useState(0);
  const [state, setState] = useState<SearchState>({ kind: 'idle' });
  const abortRef = useRef<AbortController | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [inputBottom, setInputBottom] = useState(0);
  const [recents, setRecents] = useState<RecentSearch[]>([]);
  const reloadRecents = useCallback(() => {
    listRecentSearches().then(setRecents).catch(() => undefined);
  }, []);

  // Vorschläge: verzögert holen, veraltete Anfrage abbrechen, sobald weitergetippt wird.
  useEffect(() => {
    const q = query.trim();
    if (!suggestOpen || q.length < SUGGEST_MIN_CHARS) {
      setSuggestions([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      getSuggestions(q, controller.signal)
        .then((s) => !controller.signal.aborted && setSuggestions(s))
        .catch(() => undefined);
    }, SUGGEST_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, suggestOpen]);

  const showDropdown = suggestOpen && suggestions.length > 0 && query.trim().length >= SUGGEST_MIN_CHARS;
  const showRecents = suggestOpen && !query.trim() && recents.length > 0;
  const overlayOpen = showDropdown || showRecents;

  // Leeres Feld angetippt → letzte Suchen frisch aus der Datenbank.
  useEffect(() => {
    if (suggestOpen && !query.trim()) reloadRecents();
  }, [suggestOpen, query, reloadRecents]);

  const closeResults = useCallback(() => {
    abortRef.current?.abort();
    setState({ kind: 'idle' });
    setFilter(0);
  }, []);

  // Zurück-Taste schließt zuerst das Vorschlagsfenster, dann die Ergebnisse. Nur solange der Tab zu sehen ist.
  const focused = useIsFocused();
  const resultsOpen = state.kind !== 'idle';
  useEffect(() => {
    if (!focused || !(overlayOpen || resultsOpen)) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (overlayOpen) setSuggestOpen(false);
      else closeResults();
      return true;
    });
    return () => sub.remove();
  }, [focused, overlayOpen, resultsOpen, closeResults]);

  const runSearch = useCallback(async (q: string, filterIndex: number) => {
    const normalized = normalizeQuery(q);
    if (!normalized) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ kind: 'loading' });
    const show = ({ ranked, pending }: { ranked: RankedResults; pending: number }) => {
      const all = ranked.topHit ? [ranked.topHit, ...ranked.items] : ranked.items;
      // Solange noch Quellen fehlen und nichts da ist: weiter „Suche läuft“.
      if (all.length > 0 || pending === 0) setState({ kind: 'ready', ranked, all, pending });
    };
    const final = await searchAll(normalized, { types: FILTERS[filterIndex].types, signal: controller.signal, onUpdate: show });
    if (controller.signal.aborted) return;
    if (final.ranked.items.length === 0 && !final.ranked.topHit && final.errors.length > 0) {
      // Nur der häufigste Grund (meist kein Internet); was jede Quelle genau meldet, zeigt die Diagnose.
      const count = (reason: string) => final.errors.filter((e) => e === reason).length;
      setState({ kind: 'error', message: [...final.errors].sort((a, b) => count(b) - count(a))[0] });
    }
  }, []);

  const chooseFilter = useCallback(
    (index: number) => {
      setFilter(index);
      runSearch(searched, index);
    },
    [searched, runSearch],
  );

  /** Antippen: Songs mit allen Songs der Trefferliste ab hier; Alben, Playlists, DJ-Sets usw. öffnen ihre Detailseite; Sender spielen. */
  const open = useCallback((item: UnifiedItem, items: UnifiedItem[]) => {
    if (item.type === 'artist') router.push({ pathname: '/artist/[id]', params: { id: item.id, name: item.title } });
    else if (isContainer(item) || item.type === 'mix') openDetail(item);
    else if (item.type === 'track') {
      const tracks = items.filter((i) => i.type === 'track');
      AudioPlayerService.playItems(tracks, Math.max(0, tracks.indexOf(item)));
    } else AudioPlayerService.playItems([item]);
  }, []);

  const openResult = (item: UnifiedItem, items: UnifiedItem[]) => {
    remember(item);
    open(item, items);
  };

  const search = useCallback(
    (q: string) => {
      setSuggestOpen(false);
      if (!q.trim()) return;
      setQuery('');
      setSearched(q.trim());
      setFilter(0);
      runSearch(q, 0);
    },
    [runSearch],
  );

  const searchText = useCallback(
    (q: string) => {
      remember(q);
      search(q);
    },
    [search],
  );

  /** Vorschlag oder letzte Suche antippen: Künstler → Künstlerseite, Song → abspielen, Album → Detailseite, Text → volle Suche. */
  const selectSuggestion = useCallback(
    async (s: Suggestion) => {
      setSuggestOpen(false);
      Keyboard.dismiss();
      if (s.kind === 'text') return searchText(s.text);
      const { item } = s;
      setQuery('');
      remember(item);
      if (item.type === 'artist' && !item.id.startsWith('yt:artist:')) {
        if (!(await openArtistByName(item.title))) search(item.title);
      } else open(item, [item]);
    },
    [open, search, searchText],
  );

  /** Gibt es den Song auch als Datei, spielt die Datei → LOKAL. */
  const badgeOf = (item: UnifiedItem) =>
    SOURCE_BADGE[state.kind === 'ready' && state.ranked.localIds?.has(item.id) ? 'local' : item.source];

  return (
    <View style={styles.container}>
      <View style={styles.top}>
        <SearchField
          value={query}
          onChangeText={(t) => {
            setQuery(t);
            setSuggestOpen(true);
          }}
          onFocus={() => setSuggestOpen(true)}
          onSubmitEditing={() => searchText(query)}
          onLayout={(e) => setInputBottom(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}
          placeholder="Songs, Künstler, Alben, Hörbücher …"
          accessibilityLabel="Suche"
          onMicrophone={songRecognitionAvailable() ? () => router.push('/recognize') : undefined}
        />
        {resultsOpen ? (
          <View style={styles.resultsHead}>
            <Text style={styles.resultsTitle} numberOfLines={1} accessibilityRole="header">
              Ergebnisse für „{searched}“
            </Text>
            <Pressable onPress={closeResults} accessibilityRole="button" accessibilityLabel="Ergebnisse schließen" style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
              <Ionicons name="close" size={20} color={colors.textMuted} />
            </Pressable>
          </View>
        ) : (
          <Text style={styles.hint}>Jede Suche läuft automatisch über alle Musikquellen. Doppelte Treffer werden zusammengefasst.</Text>
        )}
        {/* Filter nur über den Ergebnissen, nicht während schon wieder getippt wird. */}
        {resultsOpen && !query.trim() ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
            {FILTERS.map((f, i) => (
              <Chip key={f.label} label={f.label} active={i === filter} onPress={() => chooseFilter(i)} />
            ))}
          </ScrollView>
        ) : null}
      </View>

      {state.kind === 'idle' ? (
        <DiscoverGrid />
      ) : state.kind === 'loading' ? (
        <View style={styles.pad}>
          <StateView kind="loading" message="Suche läuft …" />
        </View>
      ) : state.kind === 'error' ? (
        <View style={styles.pad}>
          <StateView
            kind="error"
            title="Suche fehlgeschlagen"
            message={state.message}
            onRetry={() => runSearch(searched, filter)}
          />
        </View>
      ) : state.all.length === 0 ? (
        <View style={styles.pad}>
          <StateView kind="empty" icon="🤷" title="Keine Treffer" message="Versuch es mit einem anderen Suchbegriff." />
        </View>
      ) : (
        <FlatList
          data={state.ranked.items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={12}
          windowSize={7}
          ListHeaderComponent={
            state.ranked.topHit ? (
              <TopHitCard
                item={state.ranked.topHit}
                label={TYPE_LABEL[state.ranked.topHit.type]}
                badge={badgeOf(state.ranked.topHit)}
                onPress={() => openResult(state.ranked.topHit!, state.all)}
                onLongPress={longPressMenu(state.ranked.topHit)}
              />
            ) : undefined
          }
          ListFooterComponent={
            state.pending > 0 ? <Text style={styles.hint}>Weitere Quellen werden durchsucht …</Text> : undefined
          }
          renderItem={({ item }) => (
            <TrackCard
              title={item.title}
              subtitle={[TYPE_LABEL[item.type], item.artist, item.album].filter(Boolean).join(' • ')}
              badge={badgeOf(item)}
              artworkUrl={item.artworkUrl}
              round={item.type === 'artist'}
              fallbackIcon={TYPE_ICON[item.type]}
              onPress={() => openResult(item, state.all)}
              onLongPress={longPressMenu(item)}
              downloadId={item.id}
              meta={item.isLive ? 'LIVE' : [item.isExplicit ? 'E' : '', formatDuration(item.durationSec)].filter(Boolean).join(' · ')}
            />
          )}
        />
      )}
      {overlayOpen && (
        <>
          {/* Tippen daneben schließt das Fenster. */}
          <Pressable style={[styles.backdrop, { top: inputBottom }]} onPress={() => setSuggestOpen(false)} accessibilityLabel="Vorschläge schließen" />
          <View style={[styles.dropdown, { top: inputBottom + spacing.xs }]}>
            {showDropdown ? (
              <SuggestionDropdown query={query.trim()} suggestions={suggestions} onSelect={selectSuggestion} />
            ) : (
              <RecentSearches
                items={recents}
                onSelect={(r) => void selectSuggestion(r.item ? { kind: 'item', item: r.item } : { kind: 'text', text: r.query })}
                onDelete={(key) => {
                  setRecents((prev) => prev.filter((r) => r.key !== key));
                  deleteRecentSearch(key).catch(() => undefined);
                }}
                onClear={() => {
                  setRecents([]);
                  clearRecentSearches().catch(() => undefined);
                }}
              />
            )}
          </View>
        </>
      )}
    </View>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  container: { flex: 1 },
  top: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, gap: spacing.md },
  hint: { color: colors.textMuted, fontSize: fonts.size.sm, lineHeight: 16 },
  chips: { gap: spacing.sm },
  resultsHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  resultsTitle: { flex: 1, color: colors.text, fontSize: fonts.size.lg, fontWeight: fonts.weight.bold },
  close: { width: 44, height: 44, marginRight: -spacing.md, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  backdrop: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  dropdown: { position: 'absolute', left: spacing.screen, right: spacing.screen },
  pad: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl },
  list: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
}));
