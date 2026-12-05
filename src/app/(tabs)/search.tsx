import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, FlatList, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { SuggestionDropdown } from '@/components/SuggestionDropdown';

import { Chip } from '@/components/ui/Chip';
import { StateView } from '@/components/ui/StateView';
import { TopHitCard } from '@/components/ui/TopHitCard';
import { TrackCard } from '@/components/ui/TrackCard';
import { searchAll } from '@/services/AggregatorService';
import { playAlbum } from '@/services/albums';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { longPressAddToPlaylist } from '@/services/playlistStore';
import type { RankedResults } from '@/services/searchRanking';
import { getSuggestions, openArtistByName } from '@/services/SuggestionService';
import type { Suggestion } from '@/services/suggestions';
import { colors, fonts, radius, spacing } from '@/theme/theme';
import { SOURCE_BADGE, type ItemType, type UnifiedItem } from '@/types/UnifiedItem';
import { formatDuration } from '@/utils/format';

type SearchState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; ranked: RankedResults; all: UnifiedItem[]; pending: number }
  | { kind: 'error'; message: string };

const TYPE_LABEL: Record<UnifiedItem['type'], string> = {
  track: 'Song',
  album: 'Album',
  artist: 'Künstler',
  playlist: 'Playlist',
  station: 'Sender',
  audiobook: 'Hörbuch',
  podcast: 'Podcast',
  podcast_episode: 'Podcast-Folge',
  mix: 'DJ-Set',
};

const TYPE_ICON: Record<UnifiedItem['type'], string> = {
  track: '🎵',
  album: '💿',
  artist: '🎤',
  playlist: '🎶',
  station: '📻',
  audiobook: '📖',
  podcast: '🎙',
  podcast_episode: '🎙',
  mix: '🎧',
};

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

const ALBUM_FILTER = FILTERS.findIndex((f) => f.label === 'Alben');
/** Vorschläge ab dem 2. Buchstaben, nach kurzer Pause beim Tippen. */
const SUGGEST_MIN_CHARS = 2;
const SUGGEST_DELAY_MS = 250;

/** Einträge, die selbst nur Container sind: Antippen lädt ihre Titel und spielt sie. */
const CONTAINERS = new Set<ItemType>(['album', 'playlist', 'audiobook', 'podcast']);

export default function SearchScreen() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(0);
  const [state, setState] = useState<SearchState>({ kind: 'idle' });
  const abortRef = useRef<AbortController | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [inputBottom, setInputBottom] = useState(0);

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

  // Zurück-Taste schließt zuerst das Vorschlagsfenster.
  useEffect(() => {
    if (!showDropdown) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSuggestOpen(false);
      return true;
    });
    return () => sub.remove();
  }, [showDropdown]);

  const runSearch = useCallback(async (q: string, filterIndex: number) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ kind: 'loading' });
    const show = ({ ranked, pending }: { ranked: RankedResults; pending: number }) => {
      const all = ranked.topHit ? [ranked.topHit, ...ranked.items] : ranked.items;
      // Solange noch Quellen fehlen und nichts da ist: weiter „Suche läuft“.
      if (all.length > 0 || pending === 0) setState({ kind: 'ready', ranked, all, pending });
    };
    const final = await searchAll(trimmed, { types: FILTERS[filterIndex].types, signal: controller.signal, onUpdate: show });
    if (controller.signal.aborted) return;
    if (final.ranked.items.length === 0 && !final.ranked.topHit && final.errors.length > 0) {
      setState({ kind: 'error', message: final.errors.join('\n') });
    }
  }, []);

  const chooseFilter = useCallback(
    (index: number) => {
      setFilter(index);
      runSearch(query, index);
    },
    [query, runSearch],
  );

  /** Antippen: Songs mit allen Songs der Trefferliste ab hier; Sender, Sets, Folgen einzeln; Container laden ihre Titel. */
  const open = useCallback((item: UnifiedItem, items: UnifiedItem[]) => {
    if (item.type === 'artist') router.push({ pathname: '/artist/[id]', params: { id: item.id, name: item.title } });
    else if (CONTAINERS.has(item.type)) playAlbum(item);
    else if (item.type === 'track') {
      const tracks = items.filter((i) => i.type === 'track');
      AudioPlayerService.playItems(tracks, Math.max(0, tracks.indexOf(item)));
    } else AudioPlayerService.playItems([item]);
  }, []);

  const search = useCallback(
    (q: string, filterIndex: number) => {
      setSuggestOpen(false);
      setQuery(q);
      runSearch(q, filterIndex);
    },
    [runSearch],
  );

  /** Vorschlag antippen: Künstler → Künstlerseite, Song → abspielen, Album → abspielen, Text → volle Suche. */
  const selectSuggestion = useCallback(
    async (s: Suggestion) => {
      setSuggestOpen(false);
      Keyboard.dismiss();
      if (s.kind === 'text') return search(s.text, filter);
      const { item } = s;
      if (item.type === 'artist') {
        if (item.id.startsWith('yt:artist:')) open(item, []);
        else if (!(await openArtistByName(item.title))) search(item.title, filter);
      } else if (item.type === 'album') {
        // Deezer-Alben haben keine Titelliste → Albumsuche bei allen Quellen.
        if (item.source === 'yt') playAlbum(item);
        else {
          setFilter(ALBUM_FILTER);
          search(`${item.artist} ${item.title}`.trim(), ALBUM_FILTER);
        }
      } else AudioPlayerService.playItems([item]);
    },
    [filter, open, search],
  );

  return (
    <View style={styles.container}>
      <View style={styles.top}>
        <TextInput
          style={styles.input}
          value={query}
          onChangeText={(t) => {
            setQuery(t);
            setSuggestOpen(true);
          }}
          onFocus={() => setSuggestOpen(true)}
          onSubmitEditing={() => search(query, filter)}
          onLayout={(e) => setInputBottom(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}
          placeholder="Songs, Künstler, Alben, Hörbücher …"
          placeholderTextColor={colors.textMuted}
          returnKeyType="search"
          autoCorrect={false}
          accessibilityLabel="Suche"
          selectionColor={colors.accent}
        />
        <Text style={styles.hint}>Jede Suche läuft automatisch über alle Musikquellen. Doppelte Treffer werden zusammengefasst.</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
          {FILTERS.map((f, i) => (
            <Chip key={f.label} label={f.label} active={i === filter} onPress={() => chooseFilter(i)} />
          ))}
        </ScrollView>
      </View>

      {state.kind === 'idle' ? (
        <View style={styles.pad}>
          <StateView kind="empty" icon="🔍" title="Wonach suchst du?" message="Gib einen Song, Künstler oder ein Album ein." />
        </View>
      ) : state.kind === 'loading' ? (
        <View style={styles.pad}>
          <StateView kind="loading" message="Suche läuft …" />
        </View>
      ) : state.kind === 'error' ? (
        <View style={styles.pad}>
          <StateView
            kind="error"
            title="Suche fehlgeschlagen"
            message={`Keine Quelle hat geantwortet.\n${state.message}`}
            onRetry={() => runSearch(query, filter)}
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
                badge={SOURCE_BADGE[state.ranked.topHit.source]}
                onPress={() => open(state.ranked.topHit!, state.all)}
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
              badge={SOURCE_BADGE[item.source]}
              artworkUrl={item.artworkUrl}
              fallbackIcon={TYPE_ICON[item.type]}
              onPress={() => open(item, state.all)}
              onLongPress={longPressAddToPlaylist(item)}
              meta={item.isLive ? 'LIVE' : [item.isExplicit ? 'E' : '', formatDuration(item.durationSec)].filter(Boolean).join(' · ')}
            />
          )}
        />
      )}
      {showDropdown && (
        <>
          {/* Tippen daneben schließt das Fenster. */}
          <Pressable style={[styles.backdrop, { top: inputBottom }]} onPress={() => setSuggestOpen(false)} accessibilityLabel="Vorschläge schließen" />
          <View style={[styles.dropdown, { top: inputBottom + spacing.xs }]}>
            <SuggestionDropdown query={query.trim()} suggestions={suggestions} onSelect={selectSuggestion} />
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  top: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, gap: spacing.md },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg - 1,
    paddingVertical: 11,
    paddingHorizontal: 14,
    color: colors.text,
    fontSize: fonts.size.md,
  },
  hint: { color: colors.textMuted, fontSize: fonts.size.sm, lineHeight: 16 },
  chips: { gap: spacing.sm },
  backdrop: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  dropdown: { position: 'absolute', left: spacing.screen, right: spacing.screen },
  pad: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl },
  list: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
});
