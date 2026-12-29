import { Directory, File, Paths } from 'expo-file-system';

/** Größere Bilder kommen nicht in die Sicherung, sonst wird die Datei unhandlich. */
const BACKUP_MAX_BYTES = 3 * 1024 * 1024;

const EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic' };

/** Eigene Bilder (Hintergrund, Playlist-Bilder): Kopie im App-Speicher, das Original bleibt unberührt. */
export function imageStore(folderName: string) {
  const folder = () => new Directory(Paths.document, folderName);
  const fileOf = (name: string) => new File(folder(), name);

  /** Jede Kopie bekommt einen neuen Namen, sonst zeigt die App das alte Bild aus dem Zwischenspeicher. */
  function newFile(extension: string): File {
    const dir = folder();
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    return fileOf(`bild-${Date.now()}.${extension}`);
  }

  return {
    uri: (name: string): string => fileOf(name).uri,

    /** Bild auswählen und kopieren; null = abgebrochen. Gibt den Dateinamen zurück. */
    async pick(): Promise<string | null> {
      const picked = await File.pickFileAsync({ mimeTypes: ['image/*'] });
      if (picked.canceled) return null;
      const source = picked.result;
      const target = newFile(EXTENSIONS[source.type ?? ''] ?? 'jpg');
      await source.copy(target);
      return target.name;
    },

    delete(name: string): void {
      const file = fileOf(name);
      if (file.exists) file.delete();
    },

    /** Bild für die Sicherung; null = keins da oder zu groß. */
    async read(name: string): Promise<string | null> {
      const file = fileOf(name);
      return file.exists && (file.size ?? 0) <= BACKUP_MAX_BYTES ? file.base64() : null;
    },

    /** Bild aus einer Sicherung ablegen. */
    async restore(name: string, base64: string): Promise<void> {
      const target = fileOf(name);
      if (target.exists) return;
      newFile('jpg'); // legt den Ordner an
      await target.write(base64, { encoding: 'base64' });
    },
  };
}

const design = imageStore('design');
export const designImageUri = design.uri;
export const pickDesignImage = design.pick;
export const deleteDesignImage = design.delete;
export const readDesignImage = design.read;
export const restoreDesignImage = design.restore;

/** Eigene Bilder der Playlists (v9.3, Block 5). */
export const playlistImages = imageStore('playlists');
