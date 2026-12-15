import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { PillButton } from '@/components/ui/PillButton';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Artwork } from '@/components/ui/Artwork';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { getProvider } from '@/providers';
import type { ArtistDetails, ReleaseKind } from '@/providers/MusicProvider';
import { playArtistSongs } from '@/services/artistPlayback';
import { allowedItems } from '@/services/playbackSettings';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { openDetail } from '@/services/details';
import { toggleFollow, useIsFollowed } from '@/services/followStore';
import { openArtist } from '@/services/SuggestionService';
import { longPressMenu } from '@/services/playlistStore';
import { toast } from '@/services/toastStore';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { parseItemId, SOURCE_BADGE, type UnifiedItem } from '@/types/UnifiedItem';
import { formatDuration } from '@/utils/format';

/** Vorschau je Bereich; der Rest über „Alle … anzeigen“. */
const PREVIEW = 4;

type State = { kind: 'loading' } | { kind: 'ready'; artist: ArtistDetails } | { kind: 'error'; message: string };

/** Künstlerseite: Top-Songs, Alben, Singles & EPs – jeweils mit Weg zur vollständigen Liste. */
export default function ArtistScreen() {
  const styles = useStyles();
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
  const styles = useStyles();
  const { item } = artist;
  const topSongs = allowedItems(artist.topSongs);
  const followed = useIsFollowed(item);
  const params = { id: item.id, name: item.title };
  const empty = topSongs.length === 0 && artist.albums.length === 0 && artist.singles.length === 0;

  /** Alle Songs des Künstlers: startet mit den ersten, der Rest lädt im Hintergrund nach. */
  const [starting, setStarting] = useState<'shuffle' | 'play' | null>(null);
  const start = async (mode: 'shuffle' | 'play') => {
    setStarting(mode);
    try {
      await playArtistSongs(item, mode === 'shuffle');
    } catch (e) {
      toast.show(`Songs konnten nicht geladen werden: ${e instanceof Error ? e.message : String(e)}`, 4000);
    } finally {
      setStarting(null);
    }
  };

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
              onPress={() => openDetail(r)}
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
        <Artwork uri={item.artworkUrl} style={styles.photo} />
        <Text style={styles.name}>{item.title}</Text>
        <View style={styles.playRow}>
          {empty ? null : <BigButton icon="shuffle" label="Zufallswiedergabe" primary busy={starting === 'shuffle'} disabled={!!starting} onPress={() => start('shuffle')} />}
          <BigButton
            icon={followed ? 'person' : 'person-add-outline'}
            label={followed ? 'Folge ich' : 'Folgen'}
            primary={followed}
            onPress={() => toggleFollow(item)}
          />
          {empty ? null : <BigButton icon="play" label="Abspielen" busy={starting === 'play'} disabled={!!starting} onPress={() => start('play')} />}
        </View>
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
                onPress={() => AudioPlayerService.playItems(topSongs, i, undefined, item)}
                onLongPress={longPressMenu(t)}
                downloadId={t.id}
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

      {artist.similar.length > 0 ? (
        <View>
          <SectionHeader title="Ähnliche Künstler" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.similarRow}>
            {artist.similar.map((a) => (
              <Pressable
                key={a.id}
                onPress={() => void openArtist(a)}
                onLongPress={longPressMenu(a)}
                accessibilityRole="button"
                accessibilityLabel={`Künstler ${a.title}`}
                style={styles.similar}>
                <Artwork uri={a.artworkUrl} style={styles.similarPhoto} />
                <Text style={styles.similarName} numberOfLines={2}>
                  {a.title}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </ScrollView>
  );
}

interface BigButtonProps {
  icon: 'shuffle' | 'play' | 'person' | 'person-add-outline';
  label: string;
  primary?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onPress: () => void;
}

function BigButton({ icon, label, primary, busy, disabled, onPress }: BigButtonProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled }}
      style={styles.big}>
      {({ pressed }) => (
        <>
          <View style={[styles.round, primary && styles.roundPrimary, pressed && (primary ? styles.roundPrimaryPressed : styles.roundPressed)]}>
            {busy ? <ActivityIndicator color={colors.onAccent} /> : <Ionicons name={icon} size={28} color={colors.onAccent} />}
          </View>
          <Text style={styles.bigLabel} numberOfLines={1} adjustsFontSizeToFit>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

const useStyles = themedStyles(({ colors, shadows }) => ({
  similarRow: { gap: spacing.lg },
  similar: { width: 96, alignItems: 'center', gap: spacing.sm },
  similarPhoto: { width: 96, height: 96, borderRadius: radius.pill },
  similarName: { color: colors.text, fontSize: fonts.size.caption, textAlign: 'center' },
  playRow: { flexDirection: 'row', alignSelf: 'stretch', justifyContent: 'center', gap: spacing.xs },
  big: { alignItems: 'center', gap: spacing.sm, flex: 1, maxWidth: 120 },
  round: {
    width: 60,
    height: 60,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundPressed: { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder },
  roundPrimary: { backgroundColor: colors.accent, borderColor: colors.accent, ...shadows.accentGlow },
  roundPrimaryPressed: { backgroundColor: colors.accentPressed },
  bigLabel: { color: colors.text, fontSize: fonts.size.caption, fontWeight: fonts.weight.semibold },
  pad: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl },
  content: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.xxl },
  hero: { alignItems: 'center', gap: spacing.lg },
  photo: { width: 160, height: 160, borderRadius: radius.pill, backgroundColor: colors.card },
  name: { color: colors.text, fontSize: fonts.size.xl, fontWeight: fonts.weight.heavy, textAlign: 'center' },
  list: { gap: spacing.md },
  more: { alignSelf: 'flex-start', marginTop: spacing.lg },
}));
