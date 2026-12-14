import { openDatabaseSync } from 'expo-sqlite';

/**
 * Liest eine Einstellung synchron – nur für Werte, die vor dem ersten Bildschirm feststehen müssen
 * (Akzentfarbe, Audio-Fokus beim Einrichten des Players). Eigene, kurz geöffnete Verbindung.
 * Vor der ersten Migration gibt es die Tabelle noch nicht → null.
 */
export function readSettingSync(key: string): string | null {
  try {
    const db = openDatabaseSync('homebeat.db');
    try {
      return db.getFirstSync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key)?.value ?? null;
    } finally {
      db.closeSync();
    }
  } catch {
    return null;
  }
}
