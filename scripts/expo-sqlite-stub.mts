// Ersatz für expo-sqlite in Node-Selbsttests: dieselben Async-Methoden über das eingebaute node:sqlite (In-Memory).
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

let opened: DatabaseSync | undefined;

export async function openDatabaseAsync() {
  const db = new DatabaseSync(':memory:');
  opened = db;
  const args = (p: unknown[]) => (p.length === 1 && Array.isArray(p[0]) ? p[0] : p) as SQLInputValue[];
  const api = {
    execAsync: async (sql: string) => void db.exec(sql),
    runAsync: async (sql: string, ...p: unknown[]) => {
      const r = db.prepare(sql).run(...args(p));
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    getFirstAsync: async (sql: string, ...p: unknown[]) => {
      const r = db.prepare(sql).get(...args(p));
      return r ? { ...r } : null;
    },
    getAllAsync: async (sql: string, ...p: unknown[]) => db.prepare(sql).all(...args(p)).map((r) => ({ ...r })),
    withTransactionAsync: async (fn: () => Promise<void>) => {
      db.exec('BEGIN');
      try {
        await fn();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    withExclusiveTransactionAsync: async (fn: (txn: unknown) => Promise<void>) => api.withTransactionAsync(() => fn(api)),
  };
  return api;
}

/** Synchrone Lesezugriffe (settingsSync.ts) sehen dieselbe Datenbank; vor dem ersten Öffnen gibt es sie noch nicht. */
export function openDatabaseSync() {
  const db = opened;
  if (!db) throw new Error('Noch keine Datenbank geöffnet.');
  return { getFirstSync: (sql: string, ...p: SQLInputValue[]) => db.prepare(sql).get(...p) ?? null, closeSync: () => undefined };
}
