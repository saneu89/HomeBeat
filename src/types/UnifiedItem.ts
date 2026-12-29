/** Kennung jeder Quelle. Wird auch als Präfix der UnifiedItem-ID verwendet (z. B. "yt:dQw4w9WgXcQ"). */
export type SourceId =
  | 'yt'
  | 'sc'
  | 'audius'
  | 'jamendo'
  | 'archive'
  | 'openverse'
  | 'librivox'
  | 'fyyd'
  /** Apple Podcasts (iTunes-Suche). */
  | 'itunes'
  | 'hearthis'
  | 'bandcamp'
  | 'mixcloud'
  | 'jiosaavn'
  | 'radiobrowser'
  | 'deezer'
  /** Aus Spotify-Export oder CSV: nur Titel und Künstler, die Quelle wird gesucht (importMatcher.ts). */
  | 'import'
  /** Musikdatei auf dem Handy (localMusic.ts). */
  | 'local';

export type ItemType =
  | 'track'
  | 'album'
  | 'artist'
  | 'playlist'
  | 'station'
  | 'audiobook'
  | 'podcast'
  | 'podcast_episode'
  | 'mix';

/** Einheitliches Datenmodell für alle Quellen. */
export interface UnifiedItem {
  /** Immer mit Quellen-Präfix, z. B. "yt:abc123" oder "sc:98765". */
  id: string;
  type: ItemType;
  title: string;
  artist: string;
  album?: string;
  /** Erscheinungsjahr (z. B. für Alben, sortierbar). */
  year?: number;
  durationSec?: number;
  /** Höchste verfügbare Auflösung. */
  artworkUrl?: string;
  /** Emoji statt Cover (eigene Playlists in „Kürzlich gehört“). */
  icon?: string;
  source: SourceId;
  isLive: boolean;
  isExplicit: boolean;
  /** Offizielle Aufnahme (z. B. YT-Music-Song) statt Nutzer-Upload/Video – für die Rangfolge. */
  isOfficial?: boolean;
  isrc?: string;
  localFileUri?: string;
  /** Nur Radiosender: feste Stream-Adresse als Rückfall, falls das Senderverzeichnis nicht antwortet. */
  streamUrl?: string;
  /** Nur Podcasts: Adresse des RSS-Feeds (erkennt dieselbe Sendung in beiden Verzeichnissen). */
  feedUrl?: string;
  bitrateKbps?: number;
  codec?: string;
  /** Nur importierte Songs: Es wurde keine abspielbare Quelle gefunden. */
  unresolved?: boolean;
}

/** Kurzes Quellen-Kürzel für die Anzeige (nur zur Information). */
export const SOURCE_BADGE: Record<SourceId, string> = {
  yt: 'YT',
  sc: 'SC',
  audius: 'AUD',
  jamendo: 'JAM',
  archive: 'ARC',
  openverse: 'OV',
  librivox: 'LV',
  fyyd: 'FYYD',
  itunes: 'POD',
  hearthis: 'HT',
  bandcamp: 'BC',
  mixcloud: 'MC',
  jiosaavn: 'JIO',
  radiobrowser: 'RADIO',
  deezer: 'DZ',
  import: 'IMPORT',
  local: 'LOKAL',
};

/**
 * Anzeigename der Quellen (Einstellungen → Über HomeBeat).
 * Bandcamp und Mixcloud fehlen bewusst: keine offizielle Schnittstelle für Streams (siehe CLAUDE.md).
 */
export const SOURCE_NAMES: { id: SourceId; name: string }[] = [
  { id: 'yt', name: 'YouTube Music' },
  { id: 'sc', name: 'SoundCloud' },
  { id: 'audius', name: 'Audius' },
  { id: 'jamendo', name: 'Jamendo' },
  { id: 'archive', name: 'Internet Archive' },
  { id: 'openverse', name: 'Openverse' },
  { id: 'librivox', name: 'LibriVox' },
  { id: 'fyyd', name: 'fyyd' },
  { id: 'itunes', name: 'Apple Podcasts' },
  { id: 'hearthis', name: 'hearthis.at' },
  { id: 'jiosaavn', name: 'JioSaavn' },
  { id: 'radiobrowser', name: 'Radio Browser' },
];

export function makeItemId(source: SourceId, nativeId: string): string {
  return `${source}:${nativeId}`;
}

export function parseItemId(id: string): { source: SourceId; nativeId: string } {
  const idx = id.indexOf(':');
  return { source: id.slice(0, idx) as SourceId, nativeId: id.slice(idx + 1) };
}

export const TYPE_LABEL: Record<UnifiedItem['type'], string> = {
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

/** „12 Titel“, „50 Podcasts“ – Listen aus nur einer Art heißen nach ihr. */
const TYPE_PLURAL: Partial<Record<ItemType, string>> = { album: 'Alben', audiobook: 'Hörbücher', podcast: 'Podcasts', mix: 'DJ-Sets' };
export function countLabel(items: readonly UnifiedItem[]): string {
  const type = items[0]?.type;
  const plural = type && items.every((i) => i.type === type) ? TYPE_PLURAL[type] : undefined;
  return `${items.length} ${!plural ? 'Titel' : items.length === 1 ? TYPE_LABEL[type!] : plural}`;
}

export const TYPE_ICON: Record<UnifiedItem['type'], string> = {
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
