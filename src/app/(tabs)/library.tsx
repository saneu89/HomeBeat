import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Screen } from '@/components/ui/Screen';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { SortChips } from '@/components/ui/SortChips';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { getLibraryCounts, type LibraryCounts } from '@/database/libraryRepo';
import { listPlaylists, type PlaylistSummary } from '@/database/playlistRepo';
import { useFavoritesVersion } from '@/services/favoritesStore';
import { useLocalMusic } from '@/services/localMusic';
import { playlistSheets, usePlaylistsVersion } from '@/services/playlistStore';
import { useDownloadStatusKey } from '@/services/DownloadService';
import { OfflineIcon, offlineText } from '@/components/ui/OfflineStatus';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';
import { pluralize } from '@/utils/format';
import { NAME_ORDERS, sortByName, type NameOrder } from '@/utils/sortName';
import { useReload } from '@/utils/useReload';

const ORDERS: { label: string; order: 'newest' | NameOrder }[] = [{ label: 'Neueste zuerst', order: 'newest' }, ...NAME_ORDERS];

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; counts: LibraryCounts; playlists: PlaylistSummary[] }
  | { kind: 'error'; message: string };

export default function LibraryScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [order, setOrder] = useState<'newest' | NameOrder>('newest');
  const version = usePlaylistsVersion();
  const favoritesVersion = useFavoritesVersion();
  const local = useLocalMusic();

  // Versionen: nach Änderungen an Playlists, Favoriten oder Lieblingssendern sofort neu laden.
  const load = useCallback(() => {
    Promise.all([getLibraryCounts(), listPlaylists()])
      .then(([counts, playlists]) => setState({ kind: 'ready', counts, playlists }))
      .catch((e: unknown) => setState({ kind: 'error', message: errorText(e) }));
  }, []);

  // Auch, wenn ein Download fertig wird oder wegfällt (Offline-Zeichen an den Playlists).
  const downloads = useDownloadStatusKey();
  useReload(load, `${version}-${favoritesVersion}-${downloads}`);

  if (state.kind === 'loading') {
    return (
      <Screen>
        <StateView kind="loading" />
      </Screen>
    );
  }
  if (state.kind === 'error') {
    return (
      <Screen>
        <StateView kind="error" message={state.message} onRetry={load} />
      </Screen>
    );
  }

  const { counts } = state;
  // Freigabe und Suche nach eigenen Dateien: Einstellungen → Lokale Musik.
  const localCount = local?.length ?? 0;
  const playlists = order === 'newest' ? state.playlists : sortByName(state.playlists, order, (p) => p.name);
  return (
    <Screen>
      <View>
        <SectionHeader
          title="Bibliothek"
          right={
            <Pressable
              onPress={playlistSheets.openPlus}
              accessibilityRole="button"
              accessibilityLabel="Neue Playlist, importieren oder sichern"
              style={({ pressed }) => [styles.plus, pressed && styles.plusPressed]}>
              <Ionicons name="add" size={28} color={colors.text} />
            </Pressable>
          }
        />
        <View style={styles.list}>
          <TrackCard
            fallbackIcon="❤"
            title={`Favoriten (${counts.favorites})`}
            subtitle="Deine gemerkten Songs"
            meta="›"
            onPress={() => router.push('/favorites')}
          />
          <TrackCard
            fallbackIcon="🎤"
            title={`Lieblingskünstler (${counts.artists})`}
            subtitle="Künstler, denen du folgst"
            meta="›"
            onPress={() => router.push('/artists')}
          />
          <TrackCard
            fallbackIcon="📻"
            title={`Lieblingssender (${counts.stations})`}
            subtitle="Deine gemerkten Radiosender"
            meta="›"
            onPress={() => router.push('/stations')}
          />
          {counts.recognized > 0 ? (
            <TrackCard
              fallbackIcon="🎙"
              title={`Erkannt (${counts.recognized})`}
              subtitle="In den letzten 24 Stunden erkannt"
              meta="›"
              onPress={() => router.push('/recognized')}
            />
          ) : null}
        </View>
      </View>
      <View>
        <SectionHeader
          title="Eigene Playlists"
          right={<Text style={styles.sub}>{pluralize(playlists.length + (localCount > 0 ? 1 : 0), 'Playlist', 'Playlists')}</Text>}
        />
        {playlists.length === 0 && localCount === 0 ? (
          <StateView kind="empty" icon="🎶" title="Noch keine Playlists" message="Tippe oben rechts auf „+“, um deine erste anzulegen." />
        ) : (
          <View style={styles.list}>
            {playlists.length > 1 ? <SortChips orders={ORDERS} value={order} onChange={setOrder} /> : null}
            {localCount > 0 ? (
              <TrackCard fallbackIcon="📱" title="Auf diesem Handy" subtitle={pluralize(localCount, 'Song', 'Songs')} meta="›" onPress={() => router.push('/local')} />
            ) : null}
            {playlists.map((p) => (
              <TrackCard
                key={p.id}
                fallbackIcon={p.art.icon}
                artworkUrl={p.art.uri}
                title={p.name}
                subtitleIcon={<OfflineIcon total={p.downloadable} done={p.offline} saving={p.saving} />}
                subtitle={[pluralize(p.songCount, 'Song', 'Songs'), offlineText({ total: p.downloadable, done: p.offline, saving: p.saving })].filter(Boolean).join(' • ')}
                meta="›"
                onPress={() => router.push({ pathname: '/playlist/[id]', params: { id: String(p.id), name: p.name } })}
              />
            ))}
          </View>
        )}
      </View>
    </Screen>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  list: { gap: spacing.md },
  sub: { color: colors.textMuted, fontSize: fonts.size.caption },
  plus: { width: 44, height: 44, marginRight: -spacing.md, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  plusPressed: { backgroundColor: colors.accentSoft },
}));
