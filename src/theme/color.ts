/** Farbrechnung für das Farbschema (reine Funktionen, Farben als „#rrggbb“; Test: scripts/check-theme.mts). */

type Triple = [number, number, number];

export const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v);

/** Eingabe „#E11D48“, „e11d48“ oder „#e14“ → „#rrggbb“; sonst null. */
export function parseHex(input: string): string | null {
  const raw = input.trim().replace(/^#/, '').toLowerCase();
  const full = /^[0-9a-f]{3}$/.test(raw) ? [...raw].map((c) => c + c).join('') : raw;
  return /^[0-9a-f]{6}$/.test(full) ? `#${full}` : null;
}

const channels = (hex: string): Triple => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Triple;
const toHex = (rgb: number[]): string => `#${rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('')}`;

export const rgba = (hex: string, alpha: number): string => `rgba(${channels(hex).join(', ')}, ${alpha})`;

/** Deckende Mischung zweier Farben; `share` = Anteil der zweiten. */
export function mix(from: string, to: string, share: number): string {
  const [a, b] = [channels(from), channels(to)];
  return toHex(a.map((c, i) => c + (b[i] - c) * share));
}

/** Farbton 0–360, Sättigung und Helligkeit (Value) 0–1. */
export function toHsv(hex: string): Triple {
  const [r, g, b] = channels(hex).map((c) => c / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, max === 0 ? 0 : d / max, max];
}

export function fromHsv(h: number, s: number, v: number): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
  };
  return toHex([f(5), f(3), f(1)]);
}

/** Farbton wie `hex`, aber mit dieser Helligkeit (HSL, 0–1) und auf Wunsch anderer Sättigung. */
export function withLightness(hex: string, lightness: number, saturation?: number): string {
  const [h, sv, v] = toHsv(hex);
  const l = v * (1 - sv / 2);
  const s = saturation ?? (l === 0 || l === 1 ? 0 : (v - l) / Math.min(l, 1 - l));
  const value = lightness + s * Math.min(lightness, 1 - lightness);
  return fromHsv(h, value === 0 ? 0 : 2 * (1 - lightness / value), value);
}

export function lightnessOf(hex: string): number {
  const c = channels(hex);
  return (Math.max(...c) + Math.min(...c)) / 510;
}

/** Relative Leuchtdichte nach WCAG. */
export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const x = c / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Kontrast nach WCAG, 1 bis 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export const minContrast = (color: string, others: string[]): number => Math.min(...others.map((o) => contrast(color, o)));

/** Mischt `color` so weit zu `goal`, bis der Kontrast zu allen `others` reicht (oder bis nichts mehr geht). */
export function readable(color: string, others: string[], goal: string, ratio = 4.5): string {
  for (let share = 0; share < 1; share += 0.05) {
    const c = mix(color, goal, share);
    if (minContrast(c, others) >= ratio) return c;
  }
  return goal;
}

const BASE83 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';

/** Durchschnittsfarbe aus einem Blurhash (Zeichen 3–6 sind die mittlere Farbe in sRGB). */
export function blurhashColor(hash: string): string | null {
  if (hash.length < 6) return null;
  const value = [...hash.slice(2, 6)].reduce((sum, c) => sum * 83 + BASE83.indexOf(c), 0);
  return toHex([value >> 16, (value >> 8) & 255, value & 255]);
}
