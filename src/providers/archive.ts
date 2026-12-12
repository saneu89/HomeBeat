import { fetchJson } from '@/services/streams/fetchUtils';
import type { StreamAttempt } from '@/services/streams/types';
import { makeItemId, parseItemId, type ItemType, type SourceId, type UnifiedItem } from '@/types/UnifiedItem';

import type { MusicProvider, SearchOptions } from './MusicProvider';

/**
 * Internet Archive – offene APIs ohne Schlüssel (geprüft 05.12.2026):
 * Suche über advancedsearch.php, Dateiliste über /metadata/<id>, Datei unter /download/<id>/<datei>.
 * Ein Archiv-Eintrag (Konzert, Netlabel-Album) wird als Album gezeigt; Antippen spielt seine MP3-Dateien.
 * Titel-IDs: "<quelle>:<identifier>/<dateiname>" – reicht zum späteren Abspielen (Favoriten, Downloads).
 * LibriVox nutzt dieselben Wege (Hörbücher liegen im Archiv, Sammlung „librivoxaudio“).
 */
const BASE = 'https://archive.org';

/** MP3-Varianten, beste zuerst; genommen wird nur die beste vorhandene, damit kein Kapitel doppelt erscheint. */
const MP3_FORMATS = ['VBR MP3', '320Kbps MP3', '256Kbps MP3', '192Kbps MP3', '160Kbps MP3', '128Kbps MP3', '64Kbps MP3'];

interface ArchiveDoc {
  identifier: string;
  title?: string;
  creator?: string | string[];
  year?: number | string;
}

interface ArchiveFile {
  name: string;
  format?: string;
  length?: string;
  title?: string;
  track?: string;
}

const firstOf = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/** "01:13", "1:02:03" oder Sekunden ("640.61"). */
export function parseLength(v: string | undefined): number | undefined {
  if (!v) return undefined;
  const secs = v.includes(':') ? v.split(':').reduce((acc, p) => acc * 60 + Number(p), 0) : Number(v);
  return Number.isFinite(secs) && secs > 0 ? Math.round(secs) : undefined;
}

/** Lucene-Sonderzeichen entfernen, damit Nutzereingaben die Suche nicht verändern. */
const clean = (q: string) => q.replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, ' ').trim();

/** Archiv-Suche; `filter` = zusätzliche Bedingung (Sammlung). */
export async function searchArchive(
  source: SourceId,
  type: ItemType,
  query: string,
  filter: string,
  options?: SearchOptions,
): Promise<UnifiedItem[]> {
  const q = clean(query);
  if (!q) return [];
  return queryArchive(source, type, `(title:(${q}) OR creator:(${q})) AND mediatype:audio AND ${filter}`, 'downloads', options?.limit ?? 15, options?.signal);
}

/** Abfrage in Lucene-Schreibweise; `sort` = Aufrufe insgesamt oder in der letzten Woche. */
export async function queryArchive(
  source: SourceId,
  type: ItemType,
  q: string,
  sort: 'downloads' | 'week',
  limit: number,
  signal?: AbortSignal,
): Promise<UnifiedItem[]> {
  const params = new URLSearchParams({ q, rows: String(limit), output: 'json' });
  for (const f of ['identifier', 'title', 'creator', 'year']) params.append('fl[]', f);
  params.append('sort[]', `${sort} desc`);
  const data = await fetchJson<{ response?: { docs?: ArchiveDoc[] } }>(`${BASE}/advancedsearch.php?${params}`, { signal, timeoutMs: 15_000 });
  return (data.response?.docs ?? []).map((d) => ({
    id: makeItemId(source, d.identifier),
    type,
    source,
    title: d.title ?? d.identifier,
    artist: firstOf(d.creator),
    year: Number(d.year) || undefined,
    artworkUrl: `${BASE}/services/img/${encodeURIComponent(d.identifier)}`,
    isLive: false,
    isExplicit: false,
  }));
}

/** Abspielbare Dateien eines Archiv-Eintrags als Titel derselben Quelle. */
export async function archiveTracks(container: UnifiedItem, trackType: ItemType): Promise<UnifiedItem[]> {
  const { source, nativeId } = parseItemId(container.id);
  const data = await fetchJson<{ result?: ArchiveFile[] }>(`${BASE}/metadata/${encodeURIComponent(nativeId)}/files`);
  const files = data.result ?? [];
  const format = MP3_FORMATS.find((f) => files.some((file) => file.format === f));
  return files
    .filter((f) => f.format === format)
    .sort((a, b) => (parseInt(a.track ?? '', 10) || 0) - (parseInt(b.track ?? '', 10) || 0) || a.name.localeCompare(b.name))
    .map((f) => ({
      id: makeItemId(source, `${nativeId}/${f.name}`),
      type: trackType,
      source,
      title: (f.title ?? f.name.replace(/\.mp3$/i, '')).replace(/^\d+\s*-\s*/, '').replace(/\s*>$/, ''),
      artist: container.artist,
      album: container.title,
      durationSec: parseLength(f.length),
      artworkUrl: container.artworkUrl,
      isLive: false,
      isExplicit: false,
      codec: 'mp3',
    }));
}

/** Beschreibung eines Archiv-Eintrags (HTML). */
export async function archiveDescription(item: UnifiedItem): Promise<string> {
  const identifier = parseItemId(item.id).nativeId.split('/')[0];
  const data = await fetchJson<{ result?: { description?: string | string[] } }>(`${BASE}/metadata/${encodeURIComponent(identifier)}/metadata`);
  const text = data.result?.description ?? '';
  return Array.isArray(text) ? text.join('\n') : text;
}

/** Stream einer Archiv-Datei; die ID enthält Eintrag und Dateiname. */
export function archiveStreamAttempts(item: UnifiedItem): StreamAttempt[] {
  const { source, nativeId } = parseItemId(item.id);
  const slash = nativeId.indexOf('/');
  if (slash < 0) return []; // Container (Album/Hörbuch) hat keinen eigenen Stream
  const path = [nativeId.slice(0, slash), ...nativeId.slice(slash + 1).split('/')].map(encodeURIComponent).join('/');
  return [
    {
      key: source,
      resolve: async () => ({
        url: `${BASE}/download/${path}`,
        mimeType: 'audio/mpeg',
        codec: 'mp3',
        source,
        via: 'Internet Archive',
        isLocal: false,
        expiresAt: Date.now() + 60 * 60 * 1000,
      }),
    },
  ];
}

export const archiveProvider: MusicProvider = {
  id: 'archive',
  name: 'Internet Archive',
  supportedTypes: ['album'],
  isAvailable: () => true,
  // Live-Konzerte (etree), Netlabels und Musik-Uploads; Hörbücher kommen über LibriVox.
  search: (query, options) =>
    searchArchive('archive', 'album', query, 'collection:(etree OR netlabels OR audio_music OR opensource_audio) AND -collection:librivoxaudio', options),
  /** Meistgehörte Konzertmitschnitte der Woche, je Künstler höchstens drei (sonst füllen zwei Bands die Liste). */
  async getDiscoverTracks(_source, limit) {
    const shows = await queryArchive('archive', 'album', 'mediatype:etree AND format:"VBR MP3"', 'week', limit * 4);
    const perArtist = new Map<string, number>();
    return shows.filter((s) => {
      const n = (perArtist.get(s.artist) ?? 0) + 1;
      perArtist.set(s.artist, n);
      return n <= 3;
    });
  },
  getAlbumTracks: (album) => archiveTracks(album, 'track'),
  getDescription: archiveDescription,
  streamAttempts: (item) => archiveStreamAttempts(item),
};
