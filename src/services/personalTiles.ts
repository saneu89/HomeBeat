import type { PersonalKind } from '@/config/discover';
import { getPlayedSongs, type PlayedSong } from '@/database/libraryRepo';
import type { UnifiedItem } from '@/types/UnifiedItem';
import { shuffled } from '@/utils/shuffle';

import { primaryArtist } from './matching';

/**
 * Persönliche Entdecken-Kacheln, berechnet aus dem Verlauf auf diesem Gerät. Reicht er nicht, kommt eine leere Liste
 * zurück und die Kachel bleibt unsichtbar. Neuerscheinungen zeigt die Startseite (HomeService).
 */
const DAY_MS = 24 * 3_600_000;
const MIN_SONGS = { mix: 20, rediscover: 8, top: 10 };
const REDISCOVER_AFTER_MS = 60 * DAY_MS;
const REDISCOVER_MIN_PLAYS = 3;
const MIX_POOL = 150;
const MIX_PER_ARTIST = 3;

const enough = (songs: PlayedSong[], min: number, limit: number) => (songs.length >= min ? songs.slice(0, limit).map((s) => s.item) : []);

/** `songs` = meistgehörte zuerst (`getPlayedSongs`). */
export function pickFromHistory(kind: PersonalKind, songs: PlayedSong[], limit: number, now = Date.now()): UnifiedItem[] {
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

export async function getPersonalItems(kind: PersonalKind, limit: number, now = Date.now()): Promise<UnifiedItem[]> {
  return pickFromHistory(kind, await getPlayedSongs(), limit, now);
}
