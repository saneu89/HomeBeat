import { Paths } from 'expo-file-system';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { migrate } from './migrations';

const DB_NAME = 'homebeat.db';

let dbPromise: Promise<SQLiteDatabase> | null = null;

/** Öffnet die Datenbank einmalig und führt ausstehende Migrationen aus. */
export function getDb(): Promise<SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await openDatabaseAsync(DB_NAME);
      await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
      await migrate(db);
      if (Platform.OS === 'ios') await moveFileUris(db, Paths.document.uri);
      return db;
    })().catch((err: unknown) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

/**
 * iOS legt den App-Ordner bei jedem Installieren unter einem neuen Pfad an und nimmt die Dateien mit.
 * Gespeicherte Adressen von Downloads und Hör-Cache zeigen danach ins Leere → auf den heutigen Ordner umschreiben.
 */
export async function moveFileUris(db: SQLiteDatabase, documentUri: string): Promise<void> {
  const root = documentUri.replace(/\/Documents\/?$/, '');
  for (const [table, column, folder] of [
    ['downloads', 'file_uri', '/Documents/'],
    ['downloads', 'artwork_uri', '/Documents/'],
    ['play_cache', 'file_uri', '/Library/Caches/'],
  ]) {
    await db.runAsync(`UPDATE ${table} SET ${column} = ? || substr(${column}, instr(${column}, ?)) WHERE instr(${column}, ?) > 1`, root, folder, folder);
  }
}

let lastTransaction: Promise<unknown> = Promise.resolve();

/**
 * Alles in `run` gilt ganz oder gar nicht. Transaktionen laufen nacheinander, weil es nur eine Verbindung gibt
 * und SQLite keine verschachtelten kennt – `run` darf deshalb selbst keine weitere starten.
 */
export function transaction<T>(run: () => Promise<T>): Promise<T> {
  const result = lastTransaction.then(async () => {
    const db = await getDb();
    let value!: T;
    await db.withTransactionAsync(async () => {
      value = await run();
    });
    return value;
  });
  lastTransaction = result.catch(() => undefined);
  return result;
}

export async function getSchemaVersion(): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}
