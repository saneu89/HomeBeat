/** Offline-Stand einer Playlist (v9.3, Block 4). `total` = herunterladbare Songs. */
export interface OfflineCounts {
  total: number;
  done: number;
  saving: number;
}

/** Zusatztext hinter der Songzahl: „8 von 24 offline“, beim Laden der Fortschritt; vollständig oder nichts → leer. */
export function offlineText({ total, done, saving }: OfflineCounts): string | null {
  if (total === 0 || done === total) return null;
  if (saving > 0) return `Wird gespeichert … ${done}/${total}`;
  return done > 0 ? `${done} von ${total} offline` : null;
}
