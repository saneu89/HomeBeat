/** Zustand der Abrufwege und Längenprüfung (Plan v9.1, E1 und E2) – reine Logik, Test `scripts/check-playback.mts`. */

/** So lange bleibt ein toter Weg ausgelassen. */
const PAUSE_MS = 10 * 60 * 1000;
/** Erst nach so vielen verschiedenen Songs ohne Erfolg gilt ein Weg als tot, damit ein gesperrter Song ihn nicht abschaltet. */
const SONGS = 2;

/** Nur Wege, neben denen es einen besseren gibt. YTMUSIC, „frisch“ und die einzigen Wege einer Quelle werden immer versucht. */
const SKIPPABLE = /^(yt-direct:(?!YTMUSIC$|frisch$)|invidious:|piped:|jiosaavn:signed$)/;

/** Weg ohne Vorsatz des Künstler-Titel-Abgleichs: „match:yt:yt-direct:YTMUSIC“ → „yt-direct:YTMUSIC“. */
export const wayOf = (key: string) => key.replace(/^match:[^:]+:/, '');

const failed = new Map<string, { songs: Set<string>; until: number }>();

export const deadWays = {
  isDead: (key: string, now = Date.now()) => (failed.get(wayOf(key))?.until ?? 0) > now,
  noteFailure(key: string, songId: string, now = Date.now()) {
    const way = wayOf(key);
    if (!SKIPPABLE.test(way)) return;
    const f = failed.get(way) ?? { songs: new Set<string>(), until: 0 };
    f.songs.add(songId);
    if (f.songs.size >= SONGS) f.until = now + PAUSE_MS;
    failed.set(way, f);
  },
  noteSuccess: (key: string) => void failed.delete(wayOf(key)),
  /** „Erneut versuchen“: alle Wege wieder freigeben. */
  clear: () => failed.clear(),
};

/** Der Server hat geantwortet, das Netz geht also – sonst läge der Fehlschlag am Handy und nicht am Weg. */
export const serverAnswered = (failures: string[]) => failures.some((f) => /HTTP \d{3}|LOGIN_REQUIRED|UNPLAYABLE/.test(f));

/** Der YouTube-Server mit dem Song war nicht zu finden oder nicht erreichbar (toter Servername, Werbeblocker) – liegt nicht am Weg. */
export const HOST_UNREACHABLE = 'YouTube-Server nicht erreichbar';

/** Hörprobe oder abgeschnittene Datei statt des ganzen Songs (z. B. 30 s statt 3:45). */
/**
 * Echte Länge: Der iPhone-Player meldet bei manchen YouTube-m4a die doppelte Dauer (7:14 statt 3:37).
 * Liegt sie bei etwa dem Doppelten der bekannten Länge, gilt die bekannte.
 */
export function trueDuration(playerSec: number, knownSec: number | undefined, ios: boolean): number {
  if (!(playerSec > 0)) return knownSec ?? 0;
  if (ios && knownSec && knownSec > 0 && Math.abs(playerSec / knownSec - 2) < 0.1) return knownSec;
  return playerSec;
}

export const isTooShort = (actualSec: number, expectedSec: number | undefined) => !!expectedSec && expectedSec >= 60 && actualSec > 0 && actualSec < expectedSec * 0.6;

/**
 * Dasselbe aus der Dateigröße, wenn die Quelle keine Länge nennt: Wie viele kbps blieben bei der erwarteten Länge?
 * Die genannte Bitrate stimmt nicht immer (JioSaavn: 160 angegeben, 98 geliefert), deshalb erst bei deutlich weniger.
 */
export function isTooSmall(bytes: number, expectedSec: number | undefined, kbps: number | undefined): boolean {
  if (!expectedSec || expectedSec < 60) return false;
  return (bytes * 8) / expectedSec / 1000 < (kbps ? Math.min(45, kbps * 0.35) : 24);
}
