// Ersatz für expo-sqlite in Node-Selbsttests: dieselben Async-Methoden über das eingebaute node:sqlite (In-Memory).
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

export async function openDatabaseAsync() {
  const db = new DatabaseSync(':memory:');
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

/** Synchrone Lesezugriffe beim Start (settingsSync.ts) finden in den Tests keine Datei → Standardwerte. */
export function openDatabaseSync(): never {
  throw new Error('In den Selbsttests gibt es keine synchrone Datenbank.');
}
