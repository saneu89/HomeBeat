import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { PillButton } from '@/components/ui/PillButton';
import { Screen } from '@/components/ui/Screen';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { SortChips } from '@/components/ui/SortChips';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { getLibraryCounts, type LibraryCounts } from '@/database/libraryRepo';
import { listPlaylists, type PlaylistSummary } from '@/database/playlistRepo';
import { useFavoritesVersion } from '@/services/favoritesStore';
import { localMusicAvailable, useLocalMusic } from '@/services/localMusic';
import { playlistSheets, usePlaylistsVersion } from '@/services/playlistStore';
import { fonts, spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';
import { formatBytes, pluralize } from '@/utils/format';
import { NAME_ORDERS, sortByName, type NameOrder } from '@/utils/sortName';
import { useReload } from '@/utils/useReload';

const ORDERS: { label: string; order: 'newest' | NameOrder }[] = [{ label: 'Neueste zuerst', order: 'newest' }, ...NAME_ORDERS];

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; counts: LibraryCounts; playlists: PlaylistSummary[] }
  | { kind: 'error'; message: string };

export default function LibraryScreen() {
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
      .catch((e: unknown) => setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) }));
  }, []);

  useReload(load, `${version}-${favoritesVersion}`);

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
  const playlists = order === 'newest' ? state.playlists : sortByName(state.playlists, order, (p) => p.name);
  return (
    <Screen>
      <View>
        <SectionHeader
          title="Bibliothek"
          right={
            <PillButton
              label="➕ Neue Playlist"
              variant="primary"
              onPress={() => playlistSheets.openCreate()}
              style={styles.newButton}
            />
          }
        />
        <View style={styles.list}>
          <TrackCard
            fallbackIcon="📥"
            title="Playlist importieren"
            subtitle="Spotify-Datenexport oder CSV-Datei"
            meta="›"
            onPress={() => router.push('/import')}
          />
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
          <TrackCard
            fallbackIcon="✈"
            title={`Offline-Downloads (${counts.downloads})`}
            subtitle={
              counts.downloads > 0
                ? `${formatBytes(counts.downloadBytes)} auf diesem Gerät • ohne Internet hörbar`
                : 'Noch nichts heruntergeladen'
            }
            meta="›"
            onPress={() => router.push('/downloads')}
          />
          {localMusicAvailable ? (
            <TrackCard
              fallbackIcon="📱"
              title={local ? `Auf diesem Handy (${local.length})` : 'Auf diesem Handy'}
              subtitle="Deine eigenen Musikdateien"
              meta="›"
              onPress={() => router.push('/local')}
            />
          ) : null}
        </View>
      </View>
      <View>
        <SectionHeader
          title="Eigene Playlists"
          right={<Text style={styles.sub}>{pluralize(playlists.length, 'Playlist', 'Playlists')}</Text>}
        />
        {playlists.length === 0 ? (
          <StateView kind="empty" icon="🎶" title="Noch keine Playlists" message="Tippe oben auf „Neue Playlist“, um deine erste anzulegen." />
        ) : (
          <View style={styles.list}>
            {playlists.length > 1 ? <SortChips orders={ORDERS} value={order} onChange={setOrder} /> : null}
            {playlists.map((p) => (
              <TrackCard
                key={p.id}
                fallbackIcon={p.icon}
                title={p.name}
                subtitle={pluralize(p.songCount, 'Song', 'Songs')}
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
  newButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.xl },
}));
