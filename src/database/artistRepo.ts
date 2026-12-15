import type { UnifiedItem } from '@/types/UnifiedItem';

import { getDb } from './db';

/** Lieblingskünstler (Tabelle `followed_artists`, Migration 8). Die ID nennt die Quelle („yt:artist:…“, aus dem Spotify-Export „import:artist:…“). */
export interface FollowedArtist {
  item: UnifiedItem;
  addedAt: number;
}

/** Zuletzt hinzugefügte zuerst. */
export async function listFollowedArtists(): Promise<FollowedArtist[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ id: string; name: string; artwork_url: string | null; added_at: number }>(
    'SELECT * FROM followed_artists ORDER BY added_at DESC, rowid DESC',
  );
  return rows.map((r) => ({ item: artistItem(r.id, r.name, r.artwork_url ?? undefined), addedAt: r.added_at }));
}

export function artistItem(id: string, name: string, artworkUrl?: string): UnifiedItem {
  return { id, type: 'artist', title: name, artist: '', artworkUrl, source: id.slice(0, id.indexOf(':')) as UnifiedItem['source'], isLive: false, isExplicit: false };
}

/** Vorhandene bleiben unverändert; true = neu. */
export async function addFollowedArtist(artist: UnifiedItem, addedAt = Date.now()): Promise<boolean> {
  const db = await getDb();
  const { changes } = await db.runAsync(
    'INSERT OR IGNORE INTO followed_artists (id, name, artwork_url, added_at) VALUES (?, ?, ?, ?)',
    artist.id,
    artist.title,
    artist.artworkUrl ?? null,
    addedAt,
  );
  return changes > 0;
}

export async function removeFollowedArtists(ids: string[]): Promise<void> {
  const db = await getDb();
  for (const id of ids) await db.runAsync('DELETE FROM followed_artists WHERE id = ?', id);
}

/** Importierte Künstler haben zuerst kein Bild. */
export async function setFollowedArtwork(id: string, url: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE followed_artists SET artwork_url = ? WHERE id = ? AND artwork_url IS NULL', url, id);
}
