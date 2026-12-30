import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Migrationen. Index + 1 = Schema-Version (gespeichert in PRAGMA user_version).
 * Regel: Bestehende Einträge NIE ändern – nur neue Migrationen anhängen.
 */
export const MIGRATIONS: readonly string[] = [
  // 1 – Grundschema
  `
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );

  -- Metadaten aller Songs/Einträge, auf die Bibliothek, Verlauf oder Downloads verweisen.
  CREATE TABLE tracks (
    id           TEXT PRIMARY KEY NOT NULL,   -- UnifiedItem.id mit Quellen-Präfix
    type         TEXT NOT NULL,
    title        TEXT NOT NULL,
    artist       TEXT NOT NULL DEFAULT '',
    album        TEXT,
    duration_sec INTEGER,
    artwork_url  TEXT,
    source       TEXT NOT NULL,
    is_live      INTEGER NOT NULL DEFAULT 0,
    is_explicit  INTEGER NOT NULL DEFAULT 0,
    isrc         TEXT,
    updated_at   INTEGER NOT NULL
  );
  CREATE INDEX idx_tracks_artist_title ON tracks (artist, title);

  CREATE TABLE playlists (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    icon       TEXT NOT NULL DEFAULT '🎶',
    keep_offline INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE playlist_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    playlist_id INTEGER NOT NULL REFERENCES playlists (id) ON DELETE CASCADE,
    track_id    TEXT NOT NULL REFERENCES tracks (id),
    position    INTEGER NOT NULL,
    unresolved  INTEGER NOT NULL DEFAULT 0,  -- 1 = beim Import keine Quelle gefunden (markiert, nicht gelöscht)
    added_at    INTEGER NOT NULL
  );
  CREATE INDEX idx_playlist_items_order ON playlist_items (playlist_id, position);

  CREATE TABLE favorites (
    track_id TEXT PRIMARY KEY NOT NULL REFERENCES tracks (id),
    added_at INTEGER NOT NULL
  );

  CREATE TABLE downloads (
    track_id     TEXT PRIMARY KEY NOT NULL REFERENCES tracks (id),
    status       TEXT NOT NULL,              -- queued | downloading | paused | done | error
    file_uri     TEXT,
    artwork_uri  TEXT,
    bytes_total  INTEGER,
    bytes_done   INTEGER NOT NULL DEFAULT 0,
    quality      TEXT,
    bitrate_kbps INTEGER,
    codec        TEXT,
    error        TEXT,
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL
  );
  CREATE INDEX idx_downloads_status ON downloads (status);

  -- Verlauf mit Abspielzähler (ein Eintrag pro Song)
  CREATE TABLE history (
    track_id        TEXT PRIMARY KEY NOT NULL REFERENCES tracks (id),
    play_count      INTEGER NOT NULL DEFAULT 0,
    skip_count      INTEGER NOT NULL DEFAULT 0,
    first_played_at INTEGER NOT NULL,
    last_played_at  INTEGER NOT NULL
  );
  CREATE INDEX idx_history_last ON history (last_played_at DESC);

  CREATE TABLE lyrics_cache (
    cache_key   TEXT PRIMARY KEY NOT NULL,   -- normalisiert: künstler|titel|dauer
    synced      TEXT,
    plain       TEXT,
    instrumental INTEGER NOT NULL DEFAULT 0,
    fetched_at  INTEGER NOT NULL
  );
  `,
  // 2 – Zwischenspeicher für Online-Inhalte (Entdecken-Listen)
  `
  CREATE TABLE content_cache (
    cache_key  TEXT PRIMARY KEY NOT NULL,
    value      TEXT NOT NULL,                -- JSON
    fetched_at INTEGER NOT NULL
  );
  `,
  // 3 – Lieblingssender (eigene Liste mit Reihenfolge; Name, Logo und Genre stehen in tracks, die ID enthält die Sender-UUID).
  // Bisher per Herz gemerkte Sender ziehen aus den Favoriten um; ihre Stream-Adresse ist unbekannt (NULL).
  `
  CREATE TABLE favorite_stations (
    track_id   TEXT PRIMARY KEY NOT NULL REFERENCES tracks (id),
    stream_url TEXT,
    position   INTEGER NOT NULL,
    added_at   INTEGER NOT NULL
  );
  INSERT INTO favorite_stations (track_id, position, added_at)
    SELECT f.track_id, ROW_NUMBER() OVER (ORDER BY f.added_at DESC) - 1, f.added_at
    FROM favorites f JOIN tracks t ON t.id = f.track_id WHERE t.type = 'station';
  DELETE FROM favorites WHERE track_id IN (SELECT track_id FROM favorite_stations);
  `,
  // 4 – Importierte Songs (Quelle „import“): 1 = keine abspielbare Quelle gefunden (markiert, nicht gelöscht).
  // Gilt für Playlists und Favoriten; playlist_items.unresolved aus Migration 1 bleibt ungenutzt.
  `
  ALTER TABLE tracks ADD COLUMN unresolved INTEGER NOT NULL DEFAULT 0;
  `,
  // 5 – Letzte Suchen (Plan v9.0, A2): höchstens 20, `key` = normalizeQuery(query) – erneut gesucht rückt nach oben statt doppelt.
  `
  CREATE TABLE recent_searches (
    key         TEXT PRIMARY KEY NOT NULL,
    query       TEXT NOT NULL,
    searched_at INTEGER NOT NULL
  );
  `,
  // 6 – Lautheit laut Quelle, damit „Lautstärke angleichen“ auch bei Downloads wirkt.
  `
  ALTER TABLE downloads ADD COLUMN loudness_db REAL;
  `,
  // 7 – Hör-Cache: zu Ende gehörte Songs als Datei (PlayCache.ts).
  `
  CREATE TABLE play_cache (
    track_id     TEXT PRIMARY KEY NOT NULL REFERENCES tracks (id),
    file_uri     TEXT NOT NULL,
    bytes        INTEGER NOT NULL,
    source       TEXT NOT NULL,
    bitrate_kbps INTEGER,
    codec        TEXT,
    loudness_db  REAL,
    last_used    INTEGER NOT NULL
  );
  `,
  // 8 – Paket B und Phase 7: Lieblingskünstler, woraus gespielt wurde (Album, Playlist, Künstler …), Stelle in Hörbüchern
  // und Podcasts. history.reset_plays = beim Zurücksetzen der Empfehlungen schon gezählte Wiedergaben.
  `
  CREATE TABLE followed_artists (
    id          TEXT PRIMARY KEY NOT NULL,
    name        TEXT NOT NULL,
    artwork_url TEXT,
    added_at    INTEGER NOT NULL
  );
  CREATE TABLE play_contexts (
    id        TEXT PRIMARY KEY NOT NULL,
    item      TEXT NOT NULL,                 -- UnifiedItem als JSON
    played_at INTEGER NOT NULL
  );
  CREATE TABLE play_positions (
    track_id     TEXT PRIMARY KEY NOT NULL REFERENCES tracks (id),
    position_sec REAL NOT NULL,
    duration_sec REAL NOT NULL,
    context      TEXT,                       -- UnifiedItem als JSON
    updated_at   INTEGER NOT NULL
  );
  ALTER TABLE history ADD COLUMN context_id TEXT;
  ALTER TABLE history ADD COLUMN reset_plays INTEGER NOT NULL DEFAULT 0;
  `,
  // 9: Ohne diesen Index las jede Suche in der eigenen Bibliothek alle Playlist-Einträge für jeden Song.
  `
  CREATE INDEX idx_playlist_items_track ON playlist_items (track_id);
  `,
  // 10 – Letzte Suchen merken den angetippten Eintrag (UnifiedItem als JSON); leer = gesuchter Text.
  `
  ALTER TABLE recent_searches ADD COLUMN item TEXT;
  `,
  // 11 – Songerkennung (Plan v9.2): erkannte Songs mit Datum; derselbe Song (Künstler|Titel ohne Schreibweise) rückt nach oben.
  `
  CREATE TABLE recognized (
    song_key      TEXT PRIMARY KEY NOT NULL,
    title         TEXT NOT NULL,
    artist        TEXT NOT NULL,
    album         TEXT,
    artwork_url   TEXT,
    isrc          TEXT,
    shazam_key    TEXT,
    recognized_at INTEGER NOT NULL
  );
  `,
  // 12 – Playlist-Bilder (v9.3, Block 5): Bild des ersten Songs (Standard), Symbol (Emoji in `icon`) oder eigenes Bild.
  //      Bisher hatte jede Playlist ein Symbol; 🎶 war die Vorgabe und wird zum Bild des ersten Songs.
  `
  ALTER TABLE playlists ADD COLUMN cover_kind TEXT NOT NULL DEFAULT 'first';
  ALTER TABLE playlists ADD COLUMN cover_image TEXT;
  UPDATE playlists SET cover_kind = 'icon' WHERE icon <> '🎶';
  `,
  // 13 – Song aus „Kürzlich gehört“ genommen (Zeitpunkt); nach dem nächsten Hören (last_played_at später) erscheint er wieder.
  `
  ALTER TABLE history ADD COLUMN hidden_at INTEGER;
  `,
];

export async function migrate(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  for (let v = current; v < MIGRATIONS.length; v++) {
    await db.withExclusiveTransactionAsync(async (txn) => {
      await txn.execAsync(MIGRATIONS[v]);
      await txn.execAsync(`PRAGMA user_version = ${v + 1}`);
    });
  }
  return MIGRATIONS.length;
}
