/** Alles, was man unter Einstellungen → Darstellung ändern kann (settings-Schlüssel `design`, auch in der Sicherung). */
import { isHex } from './color';
import { ACCENT_HEX, DEFAULT_ACCENT, PALETTES, type PaletteId } from './theme';

export const START_TABS = ['index', 'search', 'radio', 'library'] as const;

export interface BackgroundImage {
  /** Dateiname im Ordner `design` der App. */
  file: string;
  /** Unschärfe 0–100, Abdunkeln 0–80 (Prozent). */
  blur: number;
  dim: number;
  where: 'all' | 'home' | 'player';
  /** Ausschnitt: 0 = links bzw. oben, 100 = rechts bzw. unten. */
  x: number;
  y: number;
}

export interface Design {
  palette: PaletteId;
  accent: string;
  /** Akzent und Hintergrund vom Handy („Material You“, ab Android 12); gehen vor Thema und Akzent. */
  systemColors: boolean;
  /** Eigene Farben; null = automatisch. */
  background: string | null;
  card: string | null;
  text: string | null;
  textMuted: string | null;
  mode: 'dark' | 'light' | 'system' | 'time';
  /** Nur bei `time`: dunkel von … bis … Uhr. */
  darkFrom: number;
  darkTo: number;
  amoled: boolean;
  image: BackgroundImage | null;

  font: 'standard' | 'rund' | 'schmal' | 'kraeftig';
  fontSize: 'normal' | 'gross' | 'sehrgross';
  corners: 'eckig' | 'abgerundet' | 'rund';
  compact: boolean;
  smallTiles: boolean;
  tabLabels: boolean;
  startTab: (typeof START_TABS)[number] | 'last';
  /** null = wie die Android-Einstellung „Animationen entfernen“. */
  reduceMotion: boolean | null;

  playerStyle: 'cover' | 'rund' | 'platte';
  playerBackground: 'plain' | 'color' | 'blur' | 'image';
  lyricsSize: 'klein' | 'normal' | 'gross' | 'sehrgross';
  lyricsAlign: 'left' | 'center';
}

export const DEFAULT_DESIGN: Design = {
  palette: 'klassisch',
  accent: DEFAULT_ACCENT,
  systemColors: false,
  background: null,
  card: null,
  text: null,
  textMuted: null,
  mode: 'dark',
  darkFrom: 20,
  darkTo: 7,
  amoled: false,
  image: null,
  font: 'standard',
  fontSize: 'normal',
  corners: 'abgerundet',
  compact: false,
  smallTiles: false,
  tabLabels: true,
  startTab: 'index',
  reduceMotion: null,
  playerStyle: 'cover',
  playerBackground: 'plain',
  lyricsSize: 'normal',
  lyricsAlign: 'left',
};

const oneOf = (...values: readonly unknown[]) => (v: unknown) => values.includes(v);
const bool = (v: unknown) => typeof v === 'boolean';
const within = (min: number, max: number) => (v: unknown) => typeof v === 'number' && v >= min && v <= max;
const ownColor = (v: unknown) => v === null || isHex(v);

function isImage(v: unknown): boolean {
  if (v === null) return true;
  if (typeof v !== 'object') return false;
  const i = v as Partial<BackgroundImage>;
  // Nur ein Dateiname, kein Pfad: Sicherungen kommen von außen.
  return /^[\w-]+\.\w+$/.test(i.file ?? '') && [i.blur, i.x, i.y].every(within(0, 100)) && within(0, 80)(i.dim) && oneOf('all', 'home', 'player')(i.where);
}

const VALID: { [K in keyof Design]: (v: unknown) => boolean } = {
  palette: (v) => typeof v === 'string' && Object.hasOwn(PALETTES, v),
  accent: isHex,
  systemColors: bool,
  background: ownColor,
  card: ownColor,
  text: ownColor,
  textMuted: ownColor,
  mode: oneOf('dark', 'light', 'system', 'time'),
  darkFrom: within(0, 23),
  darkTo: within(0, 23),
  amoled: bool,
  image: isImage,
  font: oneOf('standard', 'rund', 'schmal', 'kraeftig'),
  fontSize: oneOf('normal', 'gross', 'sehrgross'),
  corners: oneOf('eckig', 'abgerundet', 'rund'),
  compact: bool,
  smallTiles: bool,
  tabLabels: bool,
  startTab: oneOf(...START_TABS, 'last'),
  reduceMotion: (v) => v === null || bool(v),
  playerStyle: oneOf('cover', 'rund', 'platte'),
  playerBackground: oneOf('plain', 'color', 'blur', 'image'),
  lyricsSize: oneOf('klein', 'normal', 'gross', 'sehrgross'),
  lyricsAlign: oneOf('left', 'center'),
};

/** Gespeichertes Design; Fehlendes und Ungültiges wird Standard. `oldAccent` = Akzentfarbe aus der Zeit vor Paket D („blau“). */
export function parseDesign(json: string | null, oldAccent?: string | null): Design {
  let saved: Record<string, unknown> = {};
  try {
    saved = JSON.parse(json ?? '{}') ?? {};
  } catch {
    // beschädigt → Standard
  }
  const design: Record<string, unknown> = { ...DEFAULT_DESIGN };
  if (!json && oldAccent && Object.hasOwn(ACCENT_HEX, oldAccent)) design.accent = ACCENT_HEX[oldAccent];
  for (const [key, valid] of Object.entries(VALID)) if (Object.hasOwn(saved, key) && valid(saved[key])) design[key] = saved[key];
  return design as unknown as Design;
}

/** Ist es laut Zeitplan dunkel? Gilt auch über Mitternacht. */
export const isNight = (hour: number, from: number, to: number): boolean => (from <= to ? hour >= from && hour < to : hour >= from || hour < to);
