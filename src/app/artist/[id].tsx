import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { PillButton } from '@/components/ui/PillButton';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { getProvider } from '@/providers';
import type { ArtistDetails, ReleaseKind } from '@/providers/MusicProvider';
import { playAlbum } from '@/services/albums';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { longPressAddToPlaylist } from '@/services/playlistStore';
import { colors, fonts, radius, spacing } from '@/theme/theme';
import { parseItemId, SOURCE_BADGE, type UnifiedItem } from '@/types/UnifiedItem';
import { formatDuration } from '@/utils/format';

/** Vorschau je Bereich; der Rest über „Alle … anzeigen“. */
const PREVIEW = 4;

type State = { kind: 'loading' } | { kind: 'ready'; artist: ArtistDetails } | { kind: 'error'; message: string };

/** Künstlerseite: Top-Songs, Alben, Singles & EPs – jeweils mit Weg zur vollständigen Liste. */
export default function ArtistScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(() => {
    const provider = getProvider(parseItemId(id).source);
    if (!provider?.getArtist) {
      setState({ kind: 'error', message: 'Für diese Quelle gibt es keine Künstlerseite.' });
      return;
    }
    setState({ kind: 'loading' });
    provider
      .getArtist(id)
      .then((artist) => setState({ kind: 'ready', artist }))
      .catch((e: unknown) => setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) }));
  }, [id]);

  useEffect(load, [load]);

  const title = state.kind === 'ready' ? state.artist.item.title : (name ?? 'Künstler');

  return (
    <DetailScreen title={title}>
      {state.kind === 'loading' ? (
        <View style={styles.pad}>
          <StateView kind="loading" message="Künstler wird geladen …" />
        </View>
      ) : state.kind === 'error' ? (
        <View style={styles.pad}>
          <StateView kind="error" title="Künstlerseite nicht verfügbar" message={state.message} onRetry={load} />
        </View>
      ) : (
        <ArtistBody artist={state.artist} />
      )}
    </DetailScreen>
  );
}

function ArtistBody({ artist }: { artist: ArtistDetails }) {
  const { item, topSongs } = artist;
  const params = { id: item.id, name: item.title };
  const empty = topSongs.length === 0 && artist.albums.length === 0 && artist.singles.length === 0;

  const releaseSection = (kind: ReleaseKind, heading: string, more: string, list: UnifiedItem[]) =>
    list.length === 0 ? null : (
      <View>
        <SectionHeader title={heading} />
        <View style={styles.list}>
          {list.slice(0, PREVIEW).map((r) => (
            <TrackCard
              key={r.id}
              title={r.title}
              subtitle={r.year ? String(r.year) : undefined}
              artworkUrl={r.artworkUrl}
              fallbackIcon="💿"
              onPress={() => playAlbum(r)}
              accessibilityLabel={`${r.title}${r.year ? `, ${r.year}` : ''} abspielen`}
            />
          ))}
        </View>
        <PillButton
          label={more}
          style={styles.more}
          onPress={() => router.push({ pathname: '/artist/releases', params: { ...params, kind } })}
        />
      </View>
    );

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.hero}>
        {item.artworkUrl ? <Image source={{ uri: item.artworkUrl }} style={styles.photo} contentFit="cover" /> : null}
        <Text style={styles.name}>{item.title}</Text>
      </View>

      {empty ? <StateView kind="empty" icon="🎤" title="Keine Songs gefunden" message="Zu diesem Künstler liefert die Quelle keine Titel." /> : null}

      {topSongs.length > 0 ? (
        <View>
          <SectionHeader title="Beliebte Songs" />
          <View style={styles.list}>
            {topSongs.map((t, i) => (
              <TrackCard
                key={t.id}
                title={t.title}
                subtitle={t.album}
                badge={SOURCE_BADGE[t.source]}
                artworkUrl={t.artworkUrl}
                onPress={() => AudioPlayerService.playItems(topSongs, i)}
                onLongPress={longPressAddToPlaylist(t)}
                meta={formatDuration(t.durationSec)}
              />
            ))}
          </View>
          <PillButton
            label="Alle Songs anzeigen"
            style={styles.more}
            onPress={() => router.push({ pathname: '/artist/songs', params })}
          />
        </View>
      ) : null}

      {releaseSection('albums', 'Alben', 'Alle Alben', artist.albums)}
      {releaseSection('singles', 'Singles & EPs', 'Alle Singles & EPs', artist.singles)}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl },
  content: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.xxl },
  hero: { alignItems: 'center', gap: spacing.lg },
  photo: { width: 160, height: 160, borderRadius: radius.pill, backgroundColor: colors.card },
  name: { color: colors.text, fontSize: fonts.size.xl, fontWeight: fonts.weight.heavy, textAlign: 'center' },
  list: { gap: spacing.md },
  more: { alignSelf: 'flex-start', marginTop: spacing.lg },
});
