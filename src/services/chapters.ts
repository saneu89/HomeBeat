/** Beschreibungen von Einzelaufnahmen (DJ-Sets, Konzerte) und darin enthaltene Zeitmarken. Reine Funktionen. */

export interface Chapter {
  startSec: number;
  title: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

const codePoint = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');

/** Beschreibungen des Internet Archive enthalten HTML. */
export function htmlToText(html: string): string {
  return html
    .replace(/<\s*(br|\/p|\/div|\/li|\/tr|\/h\d)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex?: string, dec?: string, name?: string) =>
      hex ? codePoint(parseInt(hex, 16)) : dec ? codePoint(Number(dec)) : (ENTITIES[name!.toLowerCase()] ?? all),
    )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const TIME = String.raw`[[(]?((?:\d{1,2}:)?\d{1,3}:\d{2})[\])]?`;
const AT_START = new RegExp(String.raw`^(?:\d{1,3}[.)]\s+)?${TIME}(?:\s*[-–—|:]\s*|\s+)(.+)$`);
const AT_END = new RegExp(String.raw`^(.+?)[\s\-–—|]+${TIME}$`);

/**
 * Titelliste mit Zeitmarken aus einer Beschreibung („00:05:29 - Titel“, „[04:20] Titel“, „3. Titel 11:56“).
 * Nur wenn mindestens drei Zeilen passen, die Zeiten aufsteigen und in die Aufnahme fallen – sonst leer,
 * damit Uhrzeiten oder Termine nicht als Titel erscheinen.
 */
export function parseChapters(text: string, durationSec?: number): Chapter[] {
  const chapters: Chapter[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const start = AT_START.exec(line);
    const end = start ? null : AT_END.exec(line);
    const time = start?.[1] ?? end?.[2];
    const title = (start?.[2] ?? end?.[1])?.replace(/^\d{1,3}[.)]\s+/, '').trim();
    if (!time || !title) continue;
    chapters.push({ startSec: time.split(':').reduce((acc, p) => acc * 60 + Number(p), 0), title });
  }
  const valid =
    chapters.length >= 3 &&
    chapters.every((c, i) => (i === 0 || c.startSec > chapters[i - 1].startSec) && (!durationSec || c.startSec < durationSec));
  return valid ? chapters : [];
}
