import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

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
      return db;
    })().catch((err: unknown) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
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
