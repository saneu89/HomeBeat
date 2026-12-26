import type { DiscoverSource } from '@/config/discover';
import type { StreamAttempt, StreamQuality } from '@/services/streams/types';
import type { ItemType, SourceId, UnifiedItem } from '@/types/UnifiedItem';

export interface SearchOptions {
  /** Abbruch, z. B. wenn der Nutzer weitertippt oder das Zeitlimit der Quelle erreicht ist. */
  signal?: AbortSignal;
  /** Gewünschte Inhaltsarten; leer/undefiniert = alle, die die Quelle liefern kann. */
  types?: ItemType[];
  limit?: number;
}

export type ReleaseKind = 'albums' | 'singles';

/** Künstlerseite: Kopf plus Vorschau (Top-Songs, erste Alben/Singles). */
export interface ArtistDetails {
  /** Der Künstler selbst (type 'artist'; title = Name). */
  item: UnifiedItem;
  topSongs: UnifiedItem[];
  albums: UnifiedItem[];
  singles: UnifiedItem[];
  /** Ähnliche Künstler; leer, wenn die Quelle keine nennt. */
  similar: UnifiedItem[];
}

export interface ArtistReleases {
  items: UnifiedItem[];
  /** false = die Quelle hat nicht alle Seiten geliefert (Liste unvollständig). */
  complete: boolean;
}

/** Gemeinsames Interface aller Musikquellen unter src/providers/. */
export interface MusicProvider {
  readonly id: SourceId;
  readonly name: string;
  /** Inhaltsarten, die diese Quelle liefern kann (für die Such-Filter nach Inhaltsart). */
  readonly supportedTypes: readonly ItemType[];
  /** false, wenn z. B. ein benötigter Schlüssel fehlt → Quelle wird still übersprungen. */
  isAvailable(): boolean;
  search(query: string, options?: SearchOptions): Promise<UnifiedItem[]>;
  /**
   * Wege, den Stream eines eigenen Eintrags (gleiche Quelle) zu holen – in Reihenfolge.
   * Fehlt die Methode, liefert die Quelle nur Metadaten (z. B. Deezer).
   */
  streamAttempts?(item: UnifiedItem, quality: Exclude<StreamQuality, 'auto'>): StreamAttempt[];
  /** Zusätzliche Zeilen für den Diagnose-Bericht (z. B. Zustand des PO-Tokens). */
  diagnostics?(): string[];
  /** Langsame Notwege (z. B. Invidious/Piped) – erst nach den Ausweichquellen anderer Anbieter. */
  fallbackStreamAttempts?(item: UnifiedItem, quality: Exclude<StreamQuality, 'auto'>): StreamAttempt[];
  /** Alles, was es von diesem Künstler verlustfrei (FLAC) gibt – für die Qualität „Beste“. */
  losslessTracks?(artist: string, signal: AbortSignal): Promise<UnifiedItem[]>;
  /** true = Quelle eignet sich, um Songs ohne eigenen Stream per „Künstler – Titel“ aufzulösen. */
  readonly canResolveMatches?: boolean;
  /** Künstlerseite (artistId = UnifiedItem-ID mit Präfix). Fehlt die Methode, hat die Quelle keine Künstlerseiten. */
  getArtist?(artistId: string): Promise<ArtistDetails>;
  /** Alle Alben bzw. alle Singles & EPs des Künstlers, vollständig. */
  getArtistReleases?(artistId: string, kind: ReleaseKind): Promise<ArtistReleases>;
  /** Alle Songs des Künstlers seitenweise (jeder Schritt = eine nachgeladene Seite, Doppelte schon zusammengefasst). */
  artistSongs?(artistId: string): AsyncGenerator<UnifiedItem[], void, void>;
  /** Suchvorschläge beim Tippen: Text-Vervollständigungen und passende Künstler/Songs/Alben. */
  suggest?(query: string, signal?: AbortSignal): Promise<{ texts: string[]; items: UnifiedItem[] }>;
  /** Beschreibung eines Eintrags (Text oder HTML), z. B. Titelliste eines DJ-Sets. */
  getDescription?(item: UnifiedItem): Promise<string>;
  /** Titel eines Albums bzw. einer Single. */
  getAlbumTracks?(album: UnifiedItem): Promise<UnifiedItem[]>;
  /** Ähnliche Songs zu einem eigenen Song (Radio-Mix), ohne ihn selbst. */
  getRadio?(song: UnifiedItem): Promise<UnifiedItem[]>;
  /** Songs einer Entdecken-Kachel (nur Einträge mit `provider` = eigene ID). */
  getDiscoverTracks?(source: DiscoverSource, limit: number): Promise<UnifiedItem[]>;
}
