import { transaction } from '@/database/db';
import { exportLibrary, importLibrary, type LibraryData, type RestoreCounts } from '@/database/backupRepo';
import { SOURCE_BADGE, TYPE_LABEL, type UnifiedItem } from '@/types/UnifiedItem';

import { parseDesign, type Design } from '@/theme/design';
import { isCoverKind } from '@/utils/playlistCover';

import { readDesignImage, restoreDesignImage } from './designImage';
import { DownloadService } from './DownloadService';
import { resetFavoritesCache } from './favoritesStore';
import { followStore } from './followStore';
import { pickFiles, saveTextFile } from './files';
import { matchImports } from './importMatcher';
import { scanLocalMusic } from './localMusic';
import { playbackSettings } from './playbackSettings';
import { playlistSheets } from './playlistStore';

/**
 * Sicherung der Bibliothek als eine JSON-Datei: Playlists, Favoriten, Lieblingskünstler, Lieblingssender (mit
 * Reihenfolge und Stream-Adresse) und Einstellungen, ohne Audiodateien. Wiederherstellen ergänzt nur und löscht nichts.
 */

const BACKUP_VERSION = 1;

export interface Backup extends LibraryData {
  createdAt: string;
  /** Hintergrundbild (Base64), fehlt bei großen Bildern. */
  designImage?: string;
}

/** Legt die Sicherung im gewählten Ordner ab; false = abgebrochen. */
export async function saveBackup(now = new Date()): Promise<boolean> {
  const library = await exportLibrary();
  const { image } = parseDesign(library.settings.design ?? null);
  const designImage = image ? ((await readDesignImage(image.file)) ?? undefined) : undefined;
  const data = { app: 'HomeBeat', backupVersion: BACKUP_VERSION, createdAt: now.toISOString(), ...library, designImage };
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return saveTextFile(`HomeBeat-Backup-${day}.json`, 'application/json', JSON.stringify(data));
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const objects = (v: unknown) => (Array.isArray(v) ? v.filter(isObject) : []);
const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
/** Eigenes Playlist-Bild: nur ein schlichter Dateiname (kein Pfad), wie ihn `imageStore` vergibt. */
const coverImage = (v: unknown) => {
  if (!isObject(v)) return undefined;
  const [file, data] = [text(v.file), text(v.data)];
  return file && data && /^bild-\d+\.(?:jpg|png|webp|gif|heic)$/.test(file) ? { file, data } : undefined;
};
/** Nur Adressen aus dem Netz – eine veränderte Datei soll nichts auf dem Handy öffnen können. */
const webUrl = (v: unknown) => (/^https?:\/\//i.test(text(v) ?? '') ? text(v) : undefined);

function parseItem(o: Json): UnifiedItem | null {
  const id = text(o.id);
  const source = id?.slice(0, id.indexOf(':')) ?? '';
  const type = text(o.type) ?? '';
  const title = text(o.title);
  if (!id || !title || !Object.hasOwn(SOURCE_BADGE, source) || !Object.hasOwn(TYPE_LABEL, type)) return null;
  return {
    id,
    type: type as UnifiedItem['type'],
    title,
    artist: text(o.artist) ?? '',
    album: text(o.album),
    durationSec: num(o.durationSec),
    artworkUrl: webUrl(o.artworkUrl),
    source: source as UnifiedItem['source'],
    isLive: o.isLive === true,
    isExplicit: o.isExplicit === true,
    isrc: text(o.isrc),
  };
}

/** Prüft die Datei streng; unbekannte und beschädigte Einträge fallen weg. */
export function parseBackup(content: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(content.replace(/^﻿/, ''));
  } catch {
    data = null;
  }
  if (!isObject(data) || data.app !== 'HomeBeat') throw new Error('Das ist keine HomeBeat-Sicherung.');
  if ((num(data.backupVersion) ?? 0) > BACKUP_VERSION) throw new Error('Die Sicherung stammt aus einer neueren App-Version. Bitte zuerst HomeBeat aktualisieren.');
  const items = objects(data.items).map(parseItem).filter((i) => i !== null);
  const known = new Set(items.map((i) => i.id));
  const entries = (list: unknown) =>
    objects(list).flatMap((o) => {
      const id = text(o.id);
      return id && known.has(id) ? [{ id, addedAt: num(o.addedAt) ?? 0, streamUrl: webUrl(o.streamUrl) }] : [];
    });
  return {
    designImage: text(data.designImage),
    createdAt: text(data.createdAt) ?? '',
    items,
    playlists: objects(data.playlists).map((p) => ({
      name: text(p.name) ?? 'Playlist ohne Namen',
      icon: text(p.icon) ?? '🎶',
      coverKind: isCoverKind(p.coverKind) ? p.coverKind : undefined,
      image: coverImage(p.image),
      createdAt: num(p.createdAt) ?? 0,
      songs: Array.isArray(p.songs) ? p.songs.filter((id): id is string => typeof id === 'string' && known.has(id)) : [],
    })),
    favorites: entries(data.favorites),
    stations: entries(data.stations),
    artists: objects(data.artists).flatMap((o) => {
      const [id, name] = [text(o.id), text(o.name)];
      const known = id && Object.hasOwn(SOURCE_BADGE, id.slice(0, id.indexOf(':')));
      return known && name ? [{ id, name, artworkUrl: webUrl(o.artworkUrl), addedAt: num(o.addedAt) ?? 0 }] : [];
    }),
    recognized: objects(data.recognized).flatMap((o) => {
      const [title, artist] = [text(o.title), text(o.artist)];
      return title && artist
        ? [{ title, artist, album: text(o.album), artworkUrl: webUrl(o.artworkUrl), isrc: text(o.isrc), key: text(o.key), at: num(o.at) ?? 0 }]
        : [];
    }),
    settings: Object.fromEntries(Object.entries(isObject(data.settings) ? data.settings : {}).filter((e): e is [string, string] => typeof e[1] === 'string')),
  };
}

/** Sicherungsdatei auswählen und prüfen; null = abgebrochen. */
export async function pickBackup(): Promise<Backup | null> {
  const [file] = await pickFiles();
  return file ? parseBackup(new TextDecoder().decode(file.bytes)) : null;
}

/** Legt das Hintergrundbild ab. Fehlt es in der Sicherung, gilt das Design ohne Bild. */
async function withImage({ settings, designImage }: Backup): Promise<Backup['settings']> {
  if (!settings.design) return settings;
  const design: Design = parseDesign(settings.design);
  const saved = !!design.image && !!designImage && (await restoreDesignImage(design.image.file, designImage).then(() => true, () => false));
  return { ...settings, design: JSON.stringify(saved ? design : { ...design, image: null }) };
}

export async function restoreBackup(backup: Backup): Promise<RestoreCounts> {
  const settings = await withImage(backup);
  const counts = await transaction(() => importLibrary({ ...backup, settings }));
  // Auch die Einstellungen gelten sofort.
  playbackSettings.reload();
  await DownloadService.reloadSettings();
  await scanLocalMusic();
  await followStore.reload();
  resetFavoritesCache();
  playlistSheets.changed();
  void matchImports();
  return counts;
}
