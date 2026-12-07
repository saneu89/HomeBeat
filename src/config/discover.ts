import type { tileColors } from '@/theme/theme';

/** Woher die Songs einer Kachel kommen. */
export type DiscoverSource =
  | { provider: 'yt'; kind: 'playlist'; id: string }
  /** Redaktionelle Neuheiten-Playlist der Seite „Neuerscheinungen“ (Land Deutschland). */
  | { provider: 'yt'; kind: 'newReleases' }
  /** Kategorie unter „Stimmungen & Genres“, Name wie auf der deutschen Seite. */
  | { provider: 'yt'; kind: 'genre'; name: string }
  /** Suche nach einer von YouTube Music zusammengestellten Playlist. */
  | { provider: 'yt'; kind: 'playlistSearch'; query: string }
  | { provider: 'deezer'; kind: 'playlist'; id: string };

export interface DiscoverTile {
  id: string;
  title: string;
  color: Exclude<keyof typeof tileColors, 'overlay'>;
  /** Der Reihe nach; die erste Quelle mit Songs gewinnt. */
  sources: DiscoverSource[];
  limit: number;
}

export interface DiscoverSection {
  title: string;
  /** So lange gilt der Zwischenspeicher. */
  ttlHours: number;
  tiles: DiscoverTile[];
}

const genre = (id: string, title: string, color: DiscoverTile['color'], name: string): DiscoverTile => ({
  id,
  title,
  color,
  limit: 100,
  sources: [
    { provider: 'yt', kind: 'genre', name },
    { provider: 'yt', kind: 'playlistSearch', query: name },
  ],
});

/** Genres, die es unter „Stimmungen & Genres“ nicht (als Songliste) gibt. */
const searched = (id: string, title: string, color: DiscoverTile['color'], query: string): DiscoverTile => ({
  id,
  title,
  color,
  limit: 100,
  sources: [{ provider: 'yt', kind: 'playlistSearch', query }],
});

export const DISCOVER: readonly DiscoverSection[] = [
  {
    title: 'Charts',
    ttlHours: 6,
    tiles: [
      {
        id: 'charts-de',
        title: 'Top 100 Deutschland',
        color: 'red',
        limit: 100,
        sources: [
          { provider: 'yt', kind: 'playlist', id: 'PL4fGSI1pDJn6KpOXlp0MH8qA9tngXaUJ-' },
          { provider: 'deezer', kind: 'playlist', id: '1111143121' },
        ],
      },
      {
        id: 'charts-welt',
        title: 'Top 50 weltweit',
        color: 'blue',
        limit: 50,
        sources: [
          { provider: 'yt', kind: 'playlist', id: 'PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i' },
          { provider: 'deezer', kind: 'playlist', id: '3155776842' },
        ],
      },
    ],
  },
  {
    title: 'Neu',
    ttlHours: 6,
    tiles: [
      {
        id: 'neu',
        title: 'Neuerscheinungen',
        color: 'green',
        limit: 100,
        sources: [
          { provider: 'yt', kind: 'newReleases' },
          { provider: 'yt', kind: 'playlistSearch', query: 'Released' },
        ],
      },
    ],
  },
  {
    title: 'Genres',
    ttlHours: 24,
    tiles: [
      genre('rock', 'Rock', 'orange', 'Rock'),
      genre('metal', 'Metal', 'slate', 'Metal'),
      searched('deathcore', 'Deathcore', 'purple', 'Deathcore'),
      genre('hiphop', 'Hip-Hop', 'amber', 'Hip-Hop'),
      genre('deutschrap', 'Deutschrap', 'red', 'Deutschrap'),
      genre('pop', 'Pop', 'pink', 'Pop'),
      searched('techno', 'Techno', 'indigo', 'Techno'),
      searched('house', 'House', 'cyan', 'House Music'),
      genre('elektronisch', 'Elektronisch', 'violet', 'Dance & Elektro'),
      genre('klassik', 'Klassik', 'olive', 'Klassische Musik'),
      genre('jazz', 'Jazz', 'blue', 'Jazz'),
      genre('schlager', 'Schlager', 'pink', 'Schlager'),
      genre('indie', 'Indie', 'teal', 'Indie & Alternative'),
      {
        id: 'punk',
        title: 'Punk',
        color: 'red',
        limit: 100,
        sources: [
          // „’90s Pop-Punk“ fest eingetragen: Die Suche nach „Punk“ trifft zuerst „Punk Indo“ (indonesisch).
          { provider: 'yt', kind: 'playlist', id: 'RDCLAK5uy_kPjcoqujX4nTKs3YhCKNIZtS67cICOsYc' },
          { provider: 'yt', kind: 'playlistSearch', query: 'Pop-Punk' },
        ],
      },
      genre('reggae', 'Reggae', 'green', 'Reggae & karibische Musik'),
      genre('country', 'Country', 'amber', 'Country & Americana'),
      searched('chill', 'Chill', 'cyan', 'Chill Tracks'),
    ],
  },
];
