import { playlistImages } from '@/services/designImage';
import type { UnifiedItem } from '@/types/UnifiedItem';
import type { CoverKind } from '@/utils/playlistCover';

import { addFollowedArtist, artistItem, listFollowedArtists } from './artistRepo';
import { getDb } from './db';
import { rowToItem, type TrackRow } from './libraryRepo';
import { appendToPlaylist } from './playlistRepo';
import { addRecognized, expiresAt, KEEP_KEY, listRecognized, parseKeepDays } from './recognizedRepo';
import { getSetting, setSetting } from './settingsRepo';
import { upsertTrack } from './trackRepo';

/** Inhalt einer Sicherung; `items` enthält jeden Eintrag einmal, die Listen verweisen über die ID darauf. */
export interface LibraryData {
  items: UnifiedItem[];
  /** `coverKind`/`image` fehlen in Sicherungen vor v9.3 (dann wie bisher: 🎶 = erster Song, sonst Symbol). */
  playlists: { name: string; icon: string; coverKind?: CoverKind; image?: { file: string; data: string }; createdAt: number; songs: string[] }[];
  favorites: { id: string; addedAt: number }[];
  stations: { id: string; addedAt: number; streamUrl?: string }[];
  /** Lieblingskünstler; fehlt in Sicherungen vor Paket B. */
  artists: { id: string; name: string; artworkUrl?: string; addedAt: number }[];
  /** Liste „Erkannt“ der Songerkennung; fehlt in Sicherungen vor Plan v9.2. */
  recognized: { title: string; artist: string; album?: string; artworkUrl?: string; isrc?: string; key?: string; at: number }[];
  settings: Record<string, string>;
}

export interface RestoreCounts {
  playlists: number;
  songs: number;
  favorites: number;
  stations: number;
  artists: number;
  recognized: number;
}

/** Einstellungen des Nutzers. Zwischenspeicher wie die Fern-Konfiguration gehören nicht in die Sicherung. */
const SETTINGS = ['radioView', 'downloads', 'playback', 'accent', 'design', 'localMusic', 'home', 'updateNotify', KEEP_KEY];

export async function exportLibrary(): Promise<LibraryData> {
  const db = await getDb();
  const rows = await db.getAllAsync<TrackRow>(
    `SELECT * FROM tracks WHERE id IN
      (SELECT track_id FROM playlist_items UNION SELECT track_id FROM favorites UNION SELECT track_id FROM favorite_stations)`,
  );
  const playlists = await db.getAllAsync<{ id: number; name: string; icon: string; cover_kind: CoverKind; cover_image: string | null; created_at: number }>(
    'SELECT * FROM playlists ORDER BY created_at, id',
  );
  // Eigene Bilder bis 3 MB, wie das Hintergrundbild; größere fehlen, die Playlist zeigt dann den ersten Song.
  const images = new Map<number, { file: string; data: string }>();
  for (const p of playlists) {
    const data = p.cover_kind === 'image' && p.cover_image ? await playlistImages.read(p.cover_image).catch(() => null) : null;
    if (data) images.set(p.id, { file: p.cover_image!, data });
  }
  const entries = await db.getAllAsync<{ playlist_id: number; track_id: string }>('SELECT playlist_id, track_id FROM playlist_items ORDER BY position, id');
  const favorites = await db.getAllAsync<{ id: string; addedAt: number }>('SELECT track_id AS id, added_at AS addedAt FROM favorites ORDER BY added_at DESC');
  const stations = await db.getAllAsync<{ id: string; addedAt: number; streamUrl: string | null }>(
    'SELECT track_id AS id, added_at AS addedAt, stream_url AS streamUrl FROM favorite_stations ORDER BY position, added_at',
  );
  const settings: Record<string, string> = {};
  for (const key of SETTINGS) {
    const value = await getSetting(key);
    if (value !== null) settings[key] = value;
  }
  return {
    items: rows.map(rowToItem),
    playlists: playlists.map((p) => ({
      name: p.name,
      icon: p.icon,
      coverKind: p.cover_kind === 'image' && !images.has(p.id) ? 'first' : p.cover_kind,
      image: images.get(p.id),
      createdAt: p.created_at,
      songs: entries.filter((e) => e.playlist_id === p.id).map((e) => e.track_id),
    })),
    favorites,
    artists: (await listFollowedArtists()).map(({ item, addedAt }) => ({ id: item.id, name: item.title, artworkUrl: item.artworkUrl, addedAt })),
    stations: stations.map((s) => ({ ...s, streamUrl: s.streamUrl ?? undefined })),
    recognized: (await listRecognized(Number.MAX_SAFE_INTEGER)).map(({ songKey: _, recognizedAt, ...song }) => ({ ...song, at: recognizedAt })),
    settings,
  };
}

/**
 * Ergänzt die Bibliothek um den Inhalt einer Sicherung (innerhalb einer Transaktion aufrufen). Vorhandenes bleibt:
 * Eine Playlist mit gleichem Namen und Anlagedatum bekommt nur die fehlenden Songs, sonst entsteht eine neue.
 * Zweimal wiederherstellen ändert deshalb nichts mehr.
 */
export async function importLibrary(data: LibraryData): Promise<RestoreCounts> {
  const db = await getDb();
  const counts: RestoreCounts = { playlists: 0, songs: 0, favorites: 0, stations: 0, artists: 0, recognized: 0 };
  const items = new Map(data.items.map((i) => [i.id, i]));
  for (const p of data.playlists) {
    const same = await db.getFirstAsync<{ id: number }>('SELECT id FROM playlists WHERE name = ? AND created_at = ?', p.name, p.createdAt);
    let id = same?.id;
    if (id === undefined) {
      const image = p.coverKind === 'image' && p.image && (await playlistImages.restore(p.image.file, p.image.data).then(() => p.image!.file, () => null));
      const kind: CoverKind = p.coverKind === 'image' ? (image ? 'image' : 'first') : (p.coverKind ?? (p.icon === '🎶' ? 'first' : 'icon'));
      id = (
        await db.runAsync(
          'INSERT INTO playlists (name, icon, cover_kind, cover_image, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
          p.name,
          p.icon,
          kind,
          image || null,
          p.createdAt,
          Date.now(),
        )
      ).lastInsertRowId;
      counts.playlists++;
    }
    counts.songs += await appendToPlaylist(id, p.songs.flatMap((s) => items.get(s) ?? []));
  }
  for (const f of data.favorites) {
    await upsertTrack(items.get(f.id)!);
    counts.favorites += (await db.runAsync('INSERT OR IGNORE INTO favorites (track_id, added_at) VALUES (?, ?)', f.id, f.addedAt)).changes;
  }
  for (const s of data.stations) {
    await upsertTrack(items.get(s.id)!);
    counts.stations += (
      await db.runAsync(
        `INSERT OR IGNORE INTO favorite_stations (track_id, stream_url, position, added_at)
         SELECT ?, ?, COALESCE(MAX(position), -1) + 1, ? FROM favorite_stations`,
        s.id,
        s.streamUrl ?? null,
        s.addedAt,
      )
    ).changes;
  }
  for (const a of data.artists) if (await addFollowedArtist(artistItem(a.id, a.name, a.artworkUrl), a.addedAt)) counts.artists++;
  // Abgelaufene nicht zurückholen; maßgeblich ist die Aufbewahrung, die nach dem Wiederherstellen gilt.
  const keep = parseKeepDays(data.settings[KEEP_KEY] ?? (await getSetting(KEEP_KEY)));
  for (const { at, ...song } of data.recognized) {
    if (expiresAt(at, keep) > Date.now() && (await addRecognized(song, at, false))) counts.recognized++;
  }
  for (const key of SETTINGS) if (data.settings[key] !== undefined) await setSetting(key, data.settings[key]);
  return counts;
}
