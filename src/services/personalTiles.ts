import type { PersonalKind } from '@/config/discover';
import { getPlayedSongs, type PlayedSong } from '@/database/libraryRepo';
import { deezerReleases } from '@/providers/deezer';
import type { UnifiedItem } from '@/types/UnifiedItem';
import { shuffled } from '@/utils/shuffle';

import { primaryArtist } from './matching';

/**
 * Persönliche Entdecken-Kacheln, berechnet aus dem Verlauf auf diesem Gerät. Reicht er nicht, kommt eine leere Liste
 * zurück und die Kachel bleibt unsichtbar. Nur „Neu von deinen Künstlern“ fragt im Netz nach (Künstlernamen an Deezer).
 */
const DAY_MS = 24 * 3_600_000;
const MIN_SONGS = { mix: 20, rediscover: 8, top: 10 };
const REDISCOVER_AFTER_MS = 60 * DAY_MS;
const REDISCOVER_MIN_PLAYS = 3;
const MIX_POOL = 150;
const MIX_PER_ARTIST = 3;
const MIN_ARTISTS = 3;
const MAX_ARTISTS = 15;
const ARTIST_MIN_PLAYS = 3;
const RELEASE_MAX_AGE_MS = 90 * DAY_MS;
const RELEASES_PER_ARTIST = 3;
/** Deezer erlaubt 50 Abfragen in 5 s; je Künstler sind es zwei. */
const PARALLEL_ARTISTS = 5;

const enough = (songs: PlayedSong[], min: number, limit: number) => (songs.length >= min ? songs.slice(0, limit).map((s) => s.item) : []);

/** `songs` = meistgehörte zuerst (`getPlayedSongs`). */
export function pickFromHistory(kind: Exclude<PersonalKind, 'newReleases'>, songs: PlayedSong[], limit: number, now = Date.now()): UnifiedItem[] {
  switch (kind) {
    case 'top':
      return enough(songs.filter((s) => s.plays >= 2), MIN_SONGS.top, limit);
    case 'rediscover':
      return enough(
        songs.filter((s) => s.plays >= REDISCOVER_MIN_PLAYS && now - s.lastPlayedAt > REDISCOVER_AFTER_MS),
        MIN_SONGS.rediscover,
        limit,
      );
    case 'mix': {
      const perArtist = new Map<string, number>();
      const pool = songs.slice(0, MIX_POOL).filter((s) => {
        const artist = primaryArtist(s.item.artist);
        const n = (perArtist.get(artist) ?? 0) + 1;
        perArtist.set(artist, n);
        return n <= MIX_PER_ARTIST;
      });
      return enough(shuffled(pool), MIN_SONGS.mix, limit);
    }
  }
}

/** Meistgehörte Künstler; leer, wenn es noch zu wenige sind. */
export function topArtists(songs: PlayedSong[]): string[] {
  const byArtist = new Map<string, { name: string; plays: number }>();
  for (const { item, plays } of songs) {
    const key = primaryArtist(item.artist);
    if (!key) continue;
    const entry = byArtist.get(key) ?? { name: item.artist.split(/,|;|\s+(?:feat|ft)\.?\s+/i)[0].trim(), plays: 0 };
    entry.plays += plays;
    byArtist.set(key, entry);
  }
  const top = [...byArtist.values()].filter((a) => a.plays >= ARTIST_MIN_PLAYS).sort((a, b) => b.plays - a.plays);
  return top.length >= MIN_ARTISTS ? top.slice(0, MAX_ARTISTS).map((a) => a.name) : [];
}

async function newReleases(artists: string[], limit: number, now: number): Promise<UnifiedItem[]> {
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const found: { item: UnifiedItem; date: string }[] = [];
  let lastError: unknown;
  let answered = 0;
  for (let i = 0; i < artists.length; i += PARALLEL_ARTISTS) {
    for (const r of await Promise.allSettled(artists.slice(i, i + PARALLEL_ARTISTS).map(deezerReleases))) {
      if (r.status === 'rejected') {
        lastError = r.reason;
        continue;
      }
      answered++;
      const recent = r.value.filter((a) => a.date >= day(now - RELEASE_MAX_AGE_MS) && a.date <= day(now));
      found.push(...recent.sort((a, b) => b.date.localeCompare(a.date)).slice(0, RELEASES_PER_ARTIST));
    }
  }
  if (answered === 0) throw lastError;
  return found.sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit).map((a) => a.item);
}

export async function getPersonalItems(kind: PersonalKind, limit: number, now = Date.now()): Promise<UnifiedItem[]> {
  const songs = await getPlayedSongs();
  if (kind !== 'newReleases') return pickFromHistory(kind, songs, limit, now);
  const artists = topArtists(songs);
  return artists.length > 0 ? newReleases(artists, limit, now) : [];
}
