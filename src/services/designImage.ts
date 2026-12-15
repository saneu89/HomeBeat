import { Directory, File, Paths } from 'expo-file-system';

/** Eigenes Hintergrundbild: Kopie im App-Speicher, das Original bleibt unberührt. */
const folder = () => new Directory(Paths.document, 'design');
const fileOf = (name: string) => new File(folder(), name);

/** Größere Bilder kommen nicht in die Sicherung, sonst wird die Datei unhandlich. */
const BACKUP_MAX_BYTES = 3 * 1024 * 1024;

export const designImageUri = (name: string): string => fileOf(name).uri;

/** Jede Kopie bekommt einen neuen Namen, sonst zeigt die App das alte Bild aus dem Zwischenspeicher. */
function newFile(extension: string): File {
  const dir = folder();
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return fileOf(`bild-${Date.now()}.${extension}`);
}

const EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic' };

/** Bild auswählen und kopieren; null = abgebrochen. Gibt den Dateinamen zurück. */
export async function pickDesignImage(): Promise<string | null> {
  const picked = await File.pickFileAsync({ mimeTypes: ['image/*'] });
  if (picked.canceled) return null;
  const source = picked.result;
  const target = newFile(EXTENSIONS[source.type ?? ''] ?? 'jpg');
  await source.copy(target);
  return target.name;
}

export function deleteDesignImage(name: string): void {
  const file = fileOf(name);
  if (file.exists) file.delete();
}

/** Bild für die Sicherung; null = keins da oder zu groß. */
export async function readDesignImage(name: string): Promise<string | null> {
  const file = fileOf(name);
  return file.exists && (file.size ?? 0) <= BACKUP_MAX_BYTES ? file.base64() : null;
}

/** Bild aus einer Sicherung ablegen. */
export async function restoreDesignImage(name: string, base64: string): Promise<void> {
  const target = fileOf(name);
  if (target.exists) return;
  newFile('jpg'); // legt den Ordner an
  await target.write(base64, { encoding: 'base64' });
}
