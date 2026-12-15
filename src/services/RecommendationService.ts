import { setFollowedArtwork } from '@/database/artistRepo';
import { pruneCache, readCache, writeCache } from '@/database/cacheRepo';
import { getFavoriteTracks, getPlayedSongs, getPlaylistSongs, resetRecommendationPlays } from '@/database/libraryRepo';
import { deezerArtist, deezerGenres, deezerRelated, deezerReleases, deezerTopTracks, type DeezerArtist, type DeezerRelease } from '@/providers/deezer';
import { musicbrainzUpcoming } from '@/providers/musicbrainz';
import type { UnifiedItem } from '@/types/UnifiedItem';
import { shuffled } from '@/utils/shuffle';

import { forgetPersonalTiles } from './DiscoverService';
import { followStore } from './followStore';
import { artistTaste, isoDay, isRelevant, type ArtistTaste, type Release } from './home';
import { foldText } from './matching';
import { playbackSettings } from './playbackSettings';
import { similarSongs, withoutKnown } from './similarSongs';

/**
 * Empfehlungen, berechnet auf dem Gerät aus Verlauf, Favoriten, Playlists und Lieblingskünstlern. Ins Netz gehen nur
 * Künstlernamen (Deezer, MusicBrainz) und einzelne Songtitel (YouTube Music). Das Ergebnis liegt 12 h in `content_cache`;
 * ist es älter, zeigt die Startseite es weiter, bis das neue fertig ist.
 */
export interface Mix {
  name: string;
  songs: UnifiedItem[];
}
export interface Recommendations {
  /** Lieblingskünstler, für die sie berechnet wurden – ändern sie sich, wird neu gerechnet. */
  basis: string;
  releases: Release[];
  songs: UnifiedItem[];
  mixes: Mix[];
}

const CACHE_KEY = 'home:empfehlungen';
const TTL_MS = 12 * 3_600_000;
const HEARD_ARTISTS = 15;
const SIMILAR_FROM = 5;
const SIMILAR_PER_ARTIST = 4;
/** Deezer wird ohnehin gedrosselt; mehr nebeneinander ließe andere Deezer-Abrufe warten. */
const PARALLEL = 5;
const SEEDS = 4;
const SONGS_PER_SEED = 10;
const GENRE_MIXES = 3;
const ARTISTS_PER_MIX = 8;
const TRACKS_PER_ARTIST = 10;
const MIN_MIX_SONGS = 10;
const MIX_SONGS = 40;
const YEAR_DAYS = 365;

/** Höchstens PARALLEL nebeneinander; einzelne Ausfälle fallen weg, scheitert alles, wirft es. */
async function eachOf<T, R>(list: T[], run: (value: T) => Promise<R | undefined>): Promise<R[]> {
  const out: R[] = [];
  let error: unknown;
  let answered = 0;
  for (let i = 0; i < list.length; i += PARALLEL) {
    for (const r of await Promise.allSettled(list.slice(i, i + PARALLEL).map(run))) {
      if (r.status === 'rejected') error = r.reason;
      else {
        answered++;
        if (r.value !== undefined) out.push(r.value);
      }
    }
  }
  if (list.length > 0 && answered === 0) throw error;
  return out;
}

interface KnownArtist {
  name: string;
  weight: number;
  followed: boolean;
  because: string;
  deezer: DeezerArtist;
  releases: DeezerRelease[];
}

/** Häufigstes Genre der Veröffentlichungen. */
function mainGenre(artist: KnownArtist): number | undefined {
  const counts = new Map<number, number>();
  for (const { genreId } of artist.releases) if (genreId) counts.set(genreId, (counts.get(genreId) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

async function buildMixes(artists: KnownArtist[]): Promise<Mix[]> {
  const names = await deezerGenres().catch(() => new Map<number, string>());
  const genres = new Map<string, { weight: number; artists: KnownArtist[] }>();
  for (const a of artists) {
    const genre = names.get(mainGenre(a) ?? -1);
    if (!genre) continue;
    const g = genres.get(genre) ?? { weight: 0, artists: [] };
    g.weight += a.weight;
    g.artists.push(a);
    genres.set(genre, g);
  }
  const plans = [
    { name: 'Lieblingskünstler', artists: artists.filter((a) => a.followed) },
    ...[...genres].sort((a, b) => b[1].weight - a[1].weight).slice(0, GENRE_MIXES).map(([name, g]) => ({ name, artists: g.artists })),
  ].map((p) => ({ ...p, artists: p.artists.slice(0, ARTISTS_PER_MIX) }));
  const needed = [...new Set(plans.flatMap((p) => p.artists))];
  const tops = new Map(await eachOf(needed, async (a) => [a, await deezerTopTracks(a.deezer.id, TRACKS_PER_ARTIST)] as const));
  return plans
    .map((p) => ({ name: p.name, songs: shuffled(withoutKnown(p.artists.flatMap((a) => tops.get(a) ?? []), [])).slice(0, MIX_SONGS) }))
    .filter((m) => m.songs.length >= MIN_MIX_SONGS);
}

async function build(basis: string, heard: ArtistTaste[]): Promise<Recommendations> {
  const now = new Date();
  const followed = followStore.get() ?? [];
  const followedNames = new Set(followed.map((f) => foldText(f.item.title)));
  const own = [
    ...followed.map((f) => ({ name: f.item.title, weight: 5 + (heard.find((h) => foldText(h.name) === foldText(f.item.title))?.weight ?? 0), followed: true })),
    ...heard.filter((h) => !followedNames.has(foldText(h.name))).slice(0, HEARD_ARTISTS).map((h) => ({ ...h, followed: false })),
  ];
  const artists: KnownArtist[] = await eachOf(own, async (a) => {
    const deezer = await deezerArtist(a.name);
    return deezer && { ...a, because: a.name, deezer, releases: await deezerReleases(deezer) };
  });

  const seen = new Set(own.map((a) => foldText(a.name)));
  const strongest = [...artists].sort((a, b) => b.weight - a.weight).slice(0, SIMILAR_FROM);
  const related = await eachOf(strongest, async (a) => ({ a, list: await deezerRelated(a.deezer.id) })).catch(() => []);
  const similar = related.flatMap(({ a, list }) =>
    list
      .filter((r) => !seen.has(foldText(r.name)) && !!seen.add(foldText(r.name)))
      .slice(0, SIMILAR_PER_ARTIST)
      // Ähnliche zählen weniger als selbst gehörte.
      .map((deezer) => ({ deezer, name: deezer.name, because: a.name, weight: a.weight / 4, followed: false })),
  );
  const all = [...artists, ...(await eachOf(similar, async (s) => ({ ...s, releases: await deezerReleases(s.deezer) })).catch(() => []))];

  const upcoming = await musicbrainzUpcoming(own.map((a) => a.name), isoDay(now, 1), isoDay(now, YEAR_DAYS)).catch(() => []);
  const known = new Map(own.map((a) => [foldText(a.name), a]));
  const releases: Release[] = [
    ...all.flatMap(({ releases, because, followed, weight }) =>
      releases.filter((r) => isRelevant(r.date, now)).map(({ item, date, kind }) => ({ item, date, kind, because, followed, weight })),
    ),
    ...upcoming.map((u) => {
      const artist = known.get(foldText(u.item.artist));
      return { ...u, because: u.item.artist, followed: !!artist?.followed, weight: artist?.weight ?? 0 };
    }),
  ];

  // Importierte Lieblingskünstler haben noch kein Bild.
  for (const f of followed) {
    const url = f.item.artworkUrl ? undefined : artists.find((a) => foldText(a.name) === foldText(f.item.title))?.deezer.artworkUrl;
    if (url) await setFollowedArtwork(f.item.id, url);
  }

  return { basis, releases, songs: await recommendedSongs(), mixes: await buildMixes(all).catch(() => []) };
}

/** Ähnliche Songs zu einigen Lieblingen, reihum gemischt, ohne schon Gehörtes. */
async function recommendedSongs(): Promise<UnifiedItem[]> {
  const [played, favorites] = await Promise.all([getPlayedSongs(), getFavoriteTracks()]);
  const songs = [...played.map((p) => p.item), ...favorites].filter((s) => s.type === 'track');
  const seeds = shuffled(withoutKnown([...songs.slice(0, 20), ...favorites.filter((f) => f.type === 'track').slice(0, 20)], [])).slice(0, SEEDS);
  const lists = (await Promise.allSettled(seeds.map((s) => similarSongs(s, songs, SONGS_PER_SEED)))).flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  return withoutKnown(Array.from({ length: SONGS_PER_SEED }, (_, i) => lists.flatMap((l) => l[i] ?? [])).flat(), []);
}

let running: Promise<boolean> | null = null;
/** Zurücksetzen während einer Berechnung → deren Ergebnis verwerfen. */
let generation = 0;

async function refresh(force: boolean): Promise<boolean> {
  if (playbackSettings.get().offlineMode) return false;
  await followStore.load();
  const [played, favorites, inPlaylists, cached] = await Promise.all([
    getPlayedSongs(),
    getFavoriteTracks(),
    getPlaylistSongs(),
    readCache<Recommendations>(CACHE_KEY).catch(() => null),
  ]);
  const heard = artistTaste(played, favorites, inPlaylists);
  const ids = (followStore.get() ?? []).map((f) => f.item.id).sort();
  // Die ersten gehörten Künstler sollen nicht erst nach 12 h zu Vorschlägen führen.
  const basis = JSON.stringify([ids, Math.min(3, heard.length)]);
  if (!force && cached?.value.basis === basis && Date.now() - cached.fetchedAt < TTL_MS) return false;
  const started = generation;
  const next: Recommendations = ids.length + heard.length > 0 ? await build(basis, heard) : { basis, releases: [], songs: await recommendedSongs(), mixes: [] };
  if (started !== generation) return false;
  await writeCache(CACHE_KEY, next);
  await followStore.reload();
  return true;
}

export const RecommendationService = {
  /** Zuletzt berechneter Stand, sofort und ohne Netz. */
  async get(): Promise<Recommendations | null> {
    return (await readCache<Recommendations>(CACHE_KEY).catch(() => null))?.value ?? null;
  },
  /** Neu berechnen, wenn nötig (`force`: immer). true = es gibt einen neuen Stand. */
  refresh(force = false): Promise<boolean> {
    return (running ??= refresh(force).finally(() => {
      running = null;
    }));
  },
  /** Berechnetes vergessen, z. B. nach „Verlauf löschen“. */
  async forget(): Promise<void> {
    generation++;
    await pruneCache('home:', Date.now() + 1);
    await forgetPersonalTiles();
  },
  /** „Empfehlungen zurücksetzen“: bisher Gehörtes zählt nicht mehr. */
  async reset(): Promise<void> {
    await resetRecommendationPlays();
    await RecommendationService.forget();
  },
};
