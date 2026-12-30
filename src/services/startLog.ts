import { getSetting, setSetting } from '@/database/settingsRepo';

/**
 * Startprotokoll (v9.3, Block 2): Wer hat den App-Code gestartet, und wurde dabei der Player eingerichtet?
 * Taucht die leere Player-Kachel wieder auf, zeigt die Diagnose so den Auslöser. Bleibt UI-frei (läuft im Hintergrund).
 */
export type StartReason = 'Oberfläche' | 'Hintergrundprüfung' | 'Android Auto' | 'Wiedergabe';

export interface StartEntry {
  at: number;
  /** Auslöser in der Reihenfolge, in der sie kamen; leer = unbekannt. */
  reasons: StartReason[];
  /** Weswegen der Player eingerichtet wurde; fehlt = gar nicht. */
  player?: StartReason;
  /** Eine verwaiste, leere Wiedergabe-Kachel wurde entfernt (orphanTile.ts). */
  tileRemoved?: boolean;
}

const KEY = 'startLog';
export const MAX_STARTS = 30;

const current: StartEntry = { at: Date.now(), reasons: [] };
let saving: Promise<void> = Promise.resolve();

export function parseStartLog(raw: string | null): StartEntry[] {
  try {
    const list: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(list) ? list.filter((e): e is StartEntry => typeof e?.at === 'number' && Array.isArray(e.reasons)) : [];
  } catch {
    return [];
  }
}

function save() {
  const entry = { ...current, reasons: [...current.reasons] };
  saving = saving
    .then(async () => {
      const list = parseStartLog(await getSetting(KEY)).filter((e) => e.at !== entry.at);
      await setSetting(KEY, JSON.stringify([...list, entry].slice(-MAX_STARTS)));
    })
    .catch(() => undefined);
  return saving;
}

/** Auslöser merken (jeder nur einmal je Start). */
export function noteStart(reason: StartReason) {
  if (!current.reasons.includes(reason)) current.reasons.push(reason);
  return save();
}

export function notePlayerSetup(reason: StartReason) {
  current.player ??= reason;
  if (!current.reasons.includes(reason)) current.reasons.push(reason);
  return save();
}

export function noteTileRemoved() {
  current.tileRemoved = true;
  return save();
}

/** Für Diagnose und Bericht, neueste zuerst. */
export async function startLogLines(): Promise<string[]> {
  await saving;
  const list = parseStartLog(await getSetting(KEY)).reverse();
  return [
    `Starts der App (letzte ${list.length}):`,
    ...list.map(
      (e) =>
        `  ${new Date(e.at).toLocaleString('de-DE')}: ${e.reasons.join(' → ') || 'unbekannt'} – ${e.player ? `Player eingerichtet (${e.player})` : 'ohne Player'}${e.tileRemoved ? ', leere Kachel entfernt' : ''}`,
    ),
  ];
}

// Jeder Start des App-Codes steht im Protokoll, auch wenn danach nichts mehr kommt („unbekannt“).
void save();
