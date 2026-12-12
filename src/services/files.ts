import { Directory, File } from 'expo-file-system';

/** Dateien über die Auswahlfenster des Handys öffnen und speichern (braucht keine Berechtigung). */

export interface PickedFile {
  /** Leer, wenn der Anbieter nur eine Nummer statt des Namens nennt (z. B. „Downloads“). */
  name: string;
  bytes: Uint8Array;
}

/** Größere Dateien passen auf schwachen Handys nicht in den Speicher. */
const MAX_BYTES = 200 * 1024 * 1024;

function displayName(uri: string): string {
  let name = uri;
  try {
    name = decodeURIComponent(uri);
  } catch {
    // Adresse mit einzelnem „%“: unverändert nehmen.
  }
  name = name.split(/[/:]/).pop() ?? '';
  return /\.\w+$/.test(name) ? name : '';
}

/** Leere Liste = abgebrochen. */
export async function pickFiles(): Promise<PickedFile[]> {
  const picked = await File.pickFileAsync({ multipleFiles: true });
  if (picked.canceled) return [];
  const files: PickedFile[] = [];
  for (const file of picked.result) {
    if ((file.size ?? 0) > MAX_BYTES) throw new Error('Die Datei ist zu groß.');
    files.push({ name: displayName(file.uri), bytes: await file.bytes() });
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
