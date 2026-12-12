import type { tileColors } from '@/theme/theme';

import { isInSeason, type Season } from './seasons';

/** Woher die Songs einer Kachel kommen. */
export type DiscoverSource =
  | { provider: 'yt'; kind: 'playlist'; id: string }
  /** Redaktionelle Neuheiten-Playlist der Seite „Neuerscheinungen“ (Land Deutschland). */
  | { provider: 'yt'; kind: 'newReleases' }
  /** Kategorie unter „Stimmungen & Genres“, Name wie auf der deutschen Seite. */
  | { provider: 'yt'; kind: 'genre'; name: string }
  /** Playlist auf einer Stimmungsseite, Titel wie auf der deutschen Seite; ohne `playlist` die erste. */
  | { provider: 'yt'; kind: 'mood'; name: string; playlist?: string }
  /** Normale Songsuche mit mehreren Begriffen, Treffer reihum gemischt. */
  | { provider: 'yt'; kind: 'search'; queries: string[] }
  /** Suche nach einer von YouTube Music zusammengestellten Playlist. */
  | { provider: 'yt'; kind: 'playlistSearch'; query: string }
  | { provider: 'deezer'; kind: 'playlist'; id: string }
  /** Beliebtes dieser Quelle: Konzerte, Hörbücher, DJ-Sets, Newcomer, Podcasts. */
  | { provider: 'archive' | 'librivox' | 'hearthis' | 'audius' | 'fyyd'; kind: 'popular' }
  /** Aktive deutschsprachige Podcasts einer fyyd-Kategorie (`/categories`). */
  | { provider: 'fyyd'; kind: 'category'; id: number }
  /** Aus dem Verlauf auf diesem Gerät (`src/services/personalTiles.ts`). */
  | { provider: 'personal'; kind: PersonalKind };

export type PersonalKind = 'mix' | 'newReleases' | 'rediscover' | 'top';

export interface DiscoverTile {
  id: string;
  title: string;
  color: Exclude<keyof typeof tileColors, 'overlay'>;
  /** Der Reihe nach; die erste Quelle mit Songs gewinnt. */
  sources: DiscoverSource[];
  limit: number;
  /** Abweichend vom Abschnitt; 0 = immer frisch. */
  ttlHours?: number;
  /** Nur in diesem Zeitraum sichtbar. */
  season?: Season;
}

export interface DiscoverSection {
  title: string;
  /** Kacheln erscheinen nur, wenn der Verlauf genug hergibt. */
  personal?: boolean;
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

/** Feste Playlist einer Stimmungsseite; gibt es sie nicht mehr, die erste der Seite. */
const mood = (id: string, title: string, color: DiscoverTile['color'], name: string, playlist: string): DiscoverTile => ({
  id,
  title,
  color,
  limit: 100,
  sources: [
    { provider: 'yt', kind: 'mood', name, playlist },
    { provider: 'yt', kind: 'mood', name },
  ],
});

const popular = (id: string, title: string, color: DiscoverTile['color'], provider: 'archive' | 'librivox' | 'hearthis' | 'audius' | 'fyyd'): DiscoverTile => ({
  id,
  title,
  color,
  limit: 50,
  sources: [{ provider, kind: 'popular' }],
});

const personal = (id: string, title: string, color: DiscoverTile['color'], kind: PersonalKind): DiscoverTile => ({
  id,
  title,
  color,
  limit: 50,
  sources: [{ provider: 'personal', kind }],
});

export const DISCOVER: readonly DiscoverSection[] = [
  {
    title: 'Saisonal',
    ttlHours: 24,
    tiles: [
      { ...mood('weihnachten', 'Weihnachten', 'red', 'Weihnachten', 'Ultimative Weihnachtshits'), season: 'weihnachten' },
      { ...searched('silvester', 'Silvester', 'indigo', 'Die größten Silvester Hits'), season: 'silvester' },
      { ...searched('karneval', 'Karneval & Fasching', 'violet', 'Karneval Hits'), season: 'karneval' },
      { ...mood('sommerhits', 'Sommerhits', 'orange', 'Sommer', 'Ultimative Sommerhits'), season: 'sommer' },
      { ...searched('halloween', 'Halloween', 'orange', 'Halloween Party'), season: 'halloween' },
    ],
  },
  {
    title: 'Für dich',
    personal: true,
    ttlHours: 24,
    tiles: [
      personal('dein-mix', 'Dein Mix', 'violet', 'mix'),
      personal('neu-von-deinen', 'Neu von deinen Künstlern', 'green', 'newReleases'),
      { ...personal('wiederentdecken', 'Wiederentdecken', 'teal', 'rediscover'), ttlHours: 0 },
      { ...personal('deine-top-50', 'Deine Top 50', 'blue', 'top'), ttlHours: 0 },
    ],
  },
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
    title: 'Stimmungen',
    ttlHours: 24,
    tiles: [
      mood('gute-laune', 'Gute Laune', 'amber', 'Gute Laune', 'The Happiest Pop Hits'),
      mood('entspannen', 'Entspannen', 'teal', 'Chillig', 'Die besten Hits zum Entspannen'),
      mood('fokus', 'Fokus & Arbeiten', 'slate', 'Konzentration', 'LoFi-Beats für die Konzentration'),
      mood('party', 'Party', 'pink', 'Party', 'Dance Party Hits'),
      mood('workout', 'Workout', 'red', 'Workout', 'Pump-Up Pop'),
      mood('einschlafen', 'Einschlafen', 'indigo', 'Schlafen', 'Einschlafen'),
      mood('romantik', 'Romantik', 'purple', 'Romantik', 'Ultimate Love Songs'),
      mood('melancholisch', 'Melancholisch', 'blue', 'Traurig', 'Verbrenn die Bilder'),
    ],
  },
  {
    title: 'Anlässe',
    ttlHours: 24,
    tiles: [
      mood('autofahrt', 'Autofahrt', 'cyan', 'Unterwegs', 'Pop Hits zum Mitsingen'),
      mood('kochen', 'Kochen', 'olive', 'Unterwegs', 'Classic Feel-Good Pop'),
      searched('grillen', 'Grillen', 'orange', 'Timeless BBQ Jams'),
      mood('gaming', 'Gaming', 'violet', 'Gaming', 'Gaming Hits'),
      {
        id: 'kinderlieder',
        title: 'Kinderlieder',
        color: 'green',
        limit: 100,
        // Die Kinder-Playlists von YouTube Music sind englisch, spanisch oder Disco-Hits – deshalb deutsche Interpreten.
        sources: [
          {
            provider: 'yt',
            kind: 'search',
            queries: ['Rolf Zuckowski Kinderlieder', 'Simone Sommerland Kinderlieder', 'Lichterkinder Kinderlieder', 'Volker Rosin Kinderlieder', 'Detlev Jöcker Kinderlieder'],
          },
          { provider: 'yt', kind: 'genre', name: 'Familie' },
        ],
      },
      {
        id: 'kinder-hoerspiele',
        title: 'Hörspiele für Kinder',
        color: 'amber',
        limit: 50,
        // Drei ???, Bibi Blocksberg, TKKG usw. gibt YouTube Music nur Premium-Kunden (Alben ohne abspielbare Titel).
        // Frei sind die Kinderhörspiele der Sender (Ohrenbär, Pumuckl, Figarino …): fyyd-Kategorie „Stories for Kids“.
        sources: [{ provider: 'fyyd', kind: 'category', id: 141 }],
      },
    ],
  },
  {
    title: 'Jahrzehnte',
    ttlHours: 24,
    tiles: [
      searched('60er', '60er', 'olive', 'Die Hits der 60er'),
      searched('70er', '70er', 'amber', 'Die Hits der 70er'),
      searched('80er', '80er', 'pink', 'Die besten Hits der 80er'),
      searched('90er', '90er', 'cyan', 'Ultimative 90er-Party'),
      searched('2000er', '2000er', 'violet', 'Megahits der 00er'),
      searched('2010er', '2010er', 'blue', 'Megahits der 10er'),
      searched('ndw', 'Neue Deutsche Welle', 'red', 'Neue Deutsche Welle'),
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
  {
    title: 'Besondere Inhalte',
    ttlHours: 24,
    tiles: [
      popular('konzerte', 'Live & Konzerte', 'red', 'archive'),
      popular('dj-sets', 'DJ-Sets & Mixe', 'indigo', 'hearthis'),
      popular('newcomer', 'Newcomer & Underground', 'green', 'audius'),
      searched('akustik', 'Akustik & Unplugged', 'amber', 'Hits Unplugged'),
      searched('instrumental', 'Instrumental', 'slate', 'Sanfte Acoustic Instrumentals'),
      popular('hoerbuecher', 'Hörbücher', 'purple', 'librivox'),
      popular('podcasts', 'Podcasts', 'teal', 'fyyd'),
    ],
  },
];

/** Abschnitte für heute; `ready` = persönliche Kacheln mit genug Inhalt. Leere Abschnitte fallen weg. */
export function visibleSections(date: Date, ready: ReadonlySet<string>): DiscoverSection[] {
  return DISCOVER.map((s) => ({
    ...s,
    tiles: s.tiles.filter((t) => (!t.season || isInSeason(t.season, date)) && (!s.personal || ready.has(t.id))),
  })).filter((s) => s.tiles.length > 0);
}
