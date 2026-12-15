import { strFromU8, unzipSync } from 'fflate';

import { makeItemId, type UnifiedItem } from '@/types/UnifiedItem';

import { foldText } from './matching';

/**
 * Liest Playlists aus dem Spotify-Datenexport (ZIP oder einzelne JSON-Dateien) und aus CSV-Dateien
 * (Exportify, TuneMyMusic, Soundiiz …). Reine Funktionen, kein Netz.
 * Feldnamen können sich ändern, deshalb werden je Angabe mehrere Namen versucht; Podcasts,
 * Hörbücher und lokale Dateien von Spotify fallen weg.
 */

export interface ImportedPlaylist {
  name: string;
  songs: UnifiedItem[];
}

export interface ImportResult {
  playlists: ImportedPlaylist[];
  favorites: UnifiedItem[];
  /** Künstler, denen bei Spotify gefolgt wird. */
  artists: UnifiedItem[];
}

/** Schutz vor Riesendateien: mehr entpackter Text passt auf schwachen Handys nicht in den Speicher. */
const MAX_ENTRY_BYTES = 50 * 1024 * 1024;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const first = (o: Json, keys: string[]) => keys.map((k) => text(o[k])).find(Boolean) ?? '';

function song(title: string, artist: string, album?: string, durationSec?: number, isrc?: string): UnifiedItem | null {
  if (!title || !artist) return null;
  return {
    // Derselbe Song aus mehreren Playlists ist ein Eintrag – die Quelle muss nur einmal gesucht werden.
    id: makeItemId('import', foldText(`${artist}|${title}`)),
    type: 'track',
    title,
    artist,
    album: album || undefined,
    durationSec,
    source: 'import',
    isLive: false,
    isExplicit: false,
    isrc: isrc || undefined,
  };
}

/** Ohne Doppelte, die erste Schreibweise bleibt. */
function unique(songs: (UnifiedItem | null)[]): UnifiedItem[] {
  const seen = new Set<string>();
  return songs.filter((s) => s !== null).filter((s) => !seen.has(s.id) && !!seen.add(s.id));
}

// ─── Spotify ─────────────────────────────────────────

/** Ein Eintrag aus `items` einer Playlist ({ track: {…} }) oder aus `tracks` der Bibliothek ({ track: 'Titel' }). */
function spotifySong(entry: unknown): UnifiedItem | null {
  if (!isObject(entry)) return null;
  const t = isObject(entry.track) ? entry.track : entry;
  return song(first(t, ['trackName', 'track', 'title', 'name']), first(t, ['artistName', 'artist']), first(t, ['albumName', 'album']));
}

function parseSpotify(data: unknown, out: ImportResult): void {
  if (!isObject(data)) return;
  if (Array.isArray(data.playlists)) {
    for (const p of data.playlists) {
      if (!isObject(p)) continue;
      const items = Array.isArray(p.items) ? p.items : Array.isArray(p.tracks) ? p.tracks : [];
      out.playlists.push({ name: first(p, ['name', 'title']) || 'Playlist ohne Namen', songs: unique(items.map(spotifySong)) });
    }
  }
  if (Array.isArray(data.tracks)) out.favorites.push(...unique(data.tracks.map(spotifySong)));
  if (Array.isArray(data.artists)) {
    const names = data.artists.map((a) => (isObject(a) ? first(a, ['name', 'artistName']) : '')).filter(Boolean);
    out.artists.push(
      ...unique(names.map((name) => ({ id: makeItemId('import', `artist:${foldText(name)}`), type: 'artist', title: name, artist: '', source: 'import', isLive: false, isExplicit: false }))),
    );
  }
}

// ─── CSV ─────────────────────────────────────────────

/** Spalten nach RFC 4180 (Anführungszeichen, Zeilenumbrüche im Feld), Trennzeichen aus der Kopfzeile erkannt. */
export function parseCsv(source: string): string[][] {
  const src = source.replace(/^﻿/, '');
  const head = src.slice(0, src.search(/[\r\n]|$/));
  const delimiter = [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (src[i + 1] === '"') field += src[i++];
      else quoted = false;
    } else if (c === '"' && !field) quoted = true;
    else if (c === delimiter || c === '\n' || c === '\r') {
      row.push(field.trim());
      field = '';
      if (c === delimiter) continue;
      if (c === '\r' && src[i + 1] === '\n') i++;
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

/** Überschriften der bekannten Dienste, in Reihenfolge der Verlässlichkeit; verglichen ohne Sonderzeichen. */
const COLUMNS = {
  title: ['trackname', 'track', 'title', 'titel', 'songname', 'song', 'name'],
  artist: ['artistnames', 'artistname', 'artists', 'artist', 'kunstlernamen', 'kunstlername', 'kunstler', 'interpret', 'interpreten'],
  album: ['albumname', 'album', 'albumtitle'],
  duration: ['trackdurationms', 'durationms', 'duration', 'dauer', 'length', 'lange', 'time', 'zeit'],
  isrc: ['isrc'],
  playlist: ['playlistname', 'playlist', 'playlisttitle'],
  type: ['type', 'typ'],
} as const;

/** „3:45“, „1:02:03“, Millisekunden oder Sekunden → Sekunden. */
function parseDuration(value: string, header: string): number | undefined {
  if (/^\d+(:\d{1,2}){1,2}$/.test(value)) return value.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
  const n = Number(value.replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return undefined;
  // Ohne Einheit in der Überschrift: Mehr als 10.000 Sekunden (knapp 3 Stunden) hat kein Song.
  return Math.round(header.endsWith('ms') || n > 10_000 ? n / 1000 : n);
}

function parseCsvFile(source: string, fileName: string, out: ImportResult): void {
  const [head, ...rows] = parseCsv(source);
  const headers = (head ?? []).map((h) => foldText(h).replace(/[^a-z0-9]/g, ''));
  const col = (key: keyof typeof COLUMNS) => COLUMNS[key].map((name) => headers.indexOf(name)).find((i) => i >= 0) ?? -1;
  const [title, artist, album, duration, isrc, playlist, type] = (['title', 'artist', 'album', 'duration', 'isrc', 'playlist', 'type'] as const).map(col);
  if (title < 0 || artist < 0) throw new Error('In der CSV-Datei fehlen die Spalten für Titel und Künstler.');

  const lists = new Map<string, (UnifiedItem | null)[]>();
  const favorites: (UnifiedItem | null)[] = [];
  for (const r of rows) {
    const kind = foldText(r[type] ?? '');
    if (kind === 'album' || kind === 'artist') continue; // TuneMyMusic: gemerkte Alben und Künstler, keine Songs
    const s = song(
      r[title] ?? '',
      (r[artist] ?? '').split(/\s*;\s*/).filter(Boolean).join(', '),
      r[album],
      parseDuration(r[duration] ?? '', headers[duration] ?? ''),
      r[isrc],
    );
    if (kind.startsWith('favorite')) favorites.push(s);
    else {
      const name = r[playlist] || fileName;
      const list = lists.get(name);
      if (list) list.push(s);
      else lists.set(name, [s]);
    }
  }
  for (const [name, songs] of lists) out.playlists.push({ name, songs: unique(songs) });
  out.favorites.push(...unique(favorites));
}

// ─── Dateien ─────────────────────────────────────────

/** UTF-8, sonst Windows-1252/Latin-1 (aus Excel gespeicherte CSV-Dateien). */
function decode(bytes: Uint8Array): string {
  const utf8 = strFromU8(bytes);
  return utf8.includes('�') ? strFromU8(bytes, true) : utf8;
}

const baseName = (path: string) => path.split('/').pop() ?? path;

/** Playlistname aus dem Dateinamen: „Meine_Roadtrip-Songs.csv“ → „Meine Roadtrip Songs“ (Bindestrich nur zwischen Wörtern). */
export function playlistNameFromFile(path: string): string {
  const name = baseName(path)
    .replace(/\.[^.\s]{1,5}$/, '')
    .replace(/_/g, ' ')
    .replace(/(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Gibt es den Namen schon (ohne Groß-/Kleinschreibung), kommt „(2)“, „(3)“ … dazu. */
export function uniqueName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map(foldText));
  let candidate = name;
  for (let n = 2; used.has(foldText(candidate)); n++) candidate = `${name} (${n})`;
  return candidate;
}

function parseFile(name: string, bytes: Uint8Array, out: ImportResult): void {
  // ZIP an der Kennung „PK“ erkennen: Der Dateiname fehlt bei manchen Datei-Anbietern.
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const entries = unzipSync(bytes, {
      filter: (f) => {
        if (!/^(playlist.*\.json|yourlibrary.*\.json|.*\.csv)$/i.test(baseName(f.name)) || f.name.startsWith('__MACOSX')) return false;
        if (f.originalSize > MAX_ENTRY_BYTES) throw new Error(`„${baseName(f.name)}“ ist zu groß.`);
        return true;
      },
    });
    const names = Object.keys(entries).sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
    if (names.length === 0) throw new Error('In der ZIP-Datei sind keine Playlists. Bei Spotify müssen die „Kontodaten“ angefordert werden.');
    for (const n of names) parseFile(n, entries[n], out);
    return;
  }
  const content = decode(bytes).replace(/^﻿/, '');
  if (/^\s*[{[]/.test(content)) {
    let data: unknown;
    try {
      data = JSON.parse(content);
    } catch {
      throw new Error('Die JSON-Datei ist beschädigt.');
    }
    if (isObject(data) && data.app === 'HomeBeat') {
      throw new Error('Das ist eine HomeBeat-Sicherung. Sie lässt sich in den Einstellungen unter „Aus Sicherung wiederherstellen“ einlesen.');
    }
    parseSpotify(data, out);
  } else parseCsvFile(content, playlistNameFromFile(name) || 'Importierte Playlist', out);
}

/** Liest alle gewählten Dateien; wirft mit verständlichem Text, wenn nichts Brauchbares darin steht. */
export function parseImportFiles(files: { name: string; bytes: Uint8Array }[]): ImportResult {
  const out: ImportResult = { playlists: [], favorites: [], artists: [] };
  for (const f of files) parseFile(f.name, f.bytes, out);
  const result = { playlists: out.playlists.filter((p) => p.songs.length > 0), favorites: unique(out.favorites), artists: unique(out.artists) };
  if (result.playlists.length === 0 && result.favorites.length + result.artists.length === 0) throw new Error('In der Datei wurden keine Songs gefunden.');
  return result;
}
