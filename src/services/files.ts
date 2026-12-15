import { Directory, File, Paths } from 'expo-file-system';

/** Dateien über die Auswahlfenster des Handys öffnen und speichern (braucht keine Berechtigung). */

export interface PickedFile {
  /** Leer, wenn sich der Name nicht ermitteln lässt. */
  name: string;
  bytes: Uint8Array;
}

/** Größere Dateien passen auf schwachen Handys nicht in den Speicher. */
const MAX_BYTES = 200 * 1024 * 1024;

function nameFromUri(uri: string): string {
  let name = uri;
  try {
    name = decodeURIComponent(uri);
  } catch {
    // Adresse mit einzelnem „%“: unverändert nehmen.
  }
  name = name.split(/[/:]/).pop() ?? '';
  return /\.\w+$/.test(name) ? name : '';
}

/**
 * Android nennt der App nur eine Adresse wie `content://…/msf%3A12`. Den Anzeigenamen gibt expo-file-system nicht heraus,
 * vergibt ihn aber beim Kopieren in einen Ordner – deshalb eine kurze Kopie im Zwischenspeicher.
 */
async function displayName(file: File): Promise<string> {
  const folder = new Directory(Paths.cache, 'import');
  try {
    if (folder.exists) folder.delete();
    folder.create();
    const { uri } = file; // `copy` kann sie ändern
    await file.copy(folder);
    const name = folder.list()[0]?.name ?? '';
    // Kennt auch der Anbieter keinen Namen, heißt die Kopie wie das Ende der Adresse („msf:12“).
    return name && !decodeURIComponent(uri).endsWith(name) ? name : nameFromUri(uri);
  } catch {
    return nameFromUri(file.uri);
  } finally {
    if (folder.exists) folder.delete();
  }
}

/** Leere Liste = abgebrochen. */
export async function pickFiles(): Promise<PickedFile[]> {
  const picked = await File.pickFileAsync({ multipleFiles: true });
  if (picked.canceled) return [];
  const files: PickedFile[] = [];
  for (const file of picked.result) {
    if ((file.size ?? 0) > MAX_BYTES) throw new Error('Die Datei ist zu groß.');
    const bytes = await file.bytes();
    files.push({ name: await displayName(file), bytes });
  }
  return files;
}

/** Ordner wählen und Textdatei dort anlegen; false = abgebrochen. */
export async function saveTextFile(name: string, mimeType: string, content: string): Promise<boolean> {
  let folder: Directory;
  try {
    folder = await Directory.pickDirectoryAsync();
  } catch (e) {
    if (/cancel/i.test(`${(e as { code?: string }).code} ${e instanceof Error ? e.message : ''}`)) return false;
    throw e;
  }
  await folder.createFile(name, mimeType).write(content);
  return true;
}
