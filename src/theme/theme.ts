/**
 * Einzige Quelle für Farben, Schriften, Abstände, Rundungen und Schatten. Keine Farbwerte außerhalb dieser Datei.
 *
 * Farben, Schatten, Schrift und Cover-Ecken hängen vom Design ab (design.ts, Einstellungen → Darstellung) und kommen
 * deshalb nur über `useTheme()` bzw. `themedStyles()` (ThemeContext.tsx) in die Oberfläche; Abstände usw. sind fest.
 */
import type { TextStyle, ViewStyle } from 'react-native';

import { contrast, lightnessOf, luminance, minContrast, mix, readable, rgba, toHsv, withLightness } from './color';
import type { Design } from './design';

const WHITE = '#ffffff';
const BLACK = '#000000';

/** Farbthemen: Akzentfarbe und Hintergrund für Dunkel und Hell. */
export const PALETTES = {
  klassisch: { label: 'Klassisch', accent: '#e11d48', dark: '#0c0d12', light: '#f4f5f9' },
  ozean: { label: 'Ozean', accent: '#0891b2', dark: '#07141d', light: '#eef7fb' },
  wald: { label: 'Wald', accent: '#059669', dark: '#0a150f', light: '#f0f8f2' },
  neon: { label: 'Neon', accent: '#d946ef', dark: '#0c0518', light: '#fbf3ff' },
  sonnenuntergang: { label: 'Sonnenuntergang', accent: '#ea580c', dark: '#1b0d13', light: '#fff5ee' },
  retro: { label: 'Retro', accent: '#d97706', dark: '#1a130a', light: '#fbf4e3' },
} as const;
export type PaletteId = keyof typeof PALETTES;

/** Akzentfarben in Reihen nach Farbton: hell, kräftig, dunkel. */
export const ACCENT_ROWS: { label: string; colors: string[] }[] = [
  { label: 'Rot', colors: ['#fb7185', '#e11d48', '#be123c'] },
  { label: 'Orange', colors: ['#fb923c', '#ea580c', '#c2410c'] },
  { label: 'Gelb', colors: ['#facc15', '#d97706', '#a16207'] },
  { label: 'Grün', colors: ['#84cc16', '#059669', '#15803d'] },
  { label: 'Türkis', colors: ['#2dd4bf', '#0891b2', '#0f766e'] },
  { label: 'Blau', colors: ['#38bdf8', '#2563eb', '#1e40af'] },
  { label: 'Violett', colors: ['#a78bfa', '#7c3aed', '#5b21b6'] },
  { label: 'Pink', colors: ['#f472b6', '#db2777', '#a21caf'] },
  { label: 'Grau', colors: ['#cbd5e1', '#64748b', '#475569'] },
];

/** Akzentfarben vor Paket D, so stehen sie noch in alten Sicherungen. */
export const ACCENT_HEX: Record<string, string> = {
  rot: '#e11d48',
  orange: '#ea580c',
  gruen: '#059669',
  tuerkis: '#0891b2',
  blau: '#2563eb',
  violett: '#7c3aed',
  pink: '#db2777',
};
export const DEFAULT_ACCENT = ACCENT_HEX.rot;

/** Farbfelder für Hintergrund, Karten und Schrift. */
export const SURFACE_SWATCHES = ['#000000', '#0c0d12', '#1f2430', '#10202e', '#12261a', '#24142e', '#2b1512', '#2a2113', '#5b6271', '#9ca3af', '#dbe4f0', '#f3f4f6', '#ffffff', '#fbf4e3', '#eaf5ee', '#fbeaf0'];

/** Farben vom Handy („Material You“). */
export interface SystemColors {
  accent: string;
  neutral: string;
}

function buildColors(design: Design, wantDark: boolean, system: SystemColors | null) {
  const palette = PALETTES[design.palette];
  const base = system ? withLightness(system.neutral, wantDark ? 0.06 : 0.96) : palette[wantDark ? 'dark' : 'light'];
  const own = design.background ?? base;
  const dark = luminance(own) < 0.2;
  const background = dark && design.amoled ? BLACK : own;
  const ink = dark ? WHITE : BLACK;
  // Getönte Aufhellung: Karten behalten so den Farbton des Hintergrunds.
  const tone = dark ? withLightness(own, 0.76, Math.min(0.63, toHsv(own)[1] * 2)) : withLightness(own, 0.25, Math.min(0.3, toHsv(own)[1] * 6));
  const lift = (share: number) => mix(own, tone, share);

  const card = design.card ?? (dark ? lift(0.07) : mix(own, WHITE, 0.85));
  const onCard = (share: number) => mix(card, tone, share);
  const surfaces = [background, card];
  const text = design.text ?? readable(dark ? '#f3f4f6' : '#14161d', [background], ink);
  const muted = readable(dark ? '#9ca3af' : '#565d6d', surfaces, ink);
  // Auf einem Hintergrundbild kräftiger: gerechnet mit der ungünstigsten Bildstelle (weiß bzw. schwarz unter der Abdunklung).
  const textMuted = design.textMuted ?? (design.image ? readable(muted, [mix(ink, background, design.image.dim / 100)], ink, 3.5) : muted);

  const accent = system?.accent ?? design.accent;
  const tint = (lightness: number) => readable(withLightness(accent, lightness), surfaces, ink);
  const signal = (color: string) => readable(color, surfaces, ink);
  return {
    dark,
    colors: {
      background,
      card,
      cardPressed: onCard(dark ? 0.06 : 0.05),
      border: design.card ? onCard(0.13) : lift(dark ? 0.17 : 0.13),
      field: dark ? mix(background, tone, 0.02) : mix(own, WHITE, 0.6),
      navBar: dark ? mix(background, BLACK, 0.15) : mix(own, WHITE, 0.5),
      iconTile: onCard(dark ? 0.09 : 0.08),
      track: lift(0.21),
      sheet: dark ? lift(0.065) : mix(own, WHITE, 0.7),

      text,
      textMuted,
      /** Regler der Schalter. */
      thumb: dark ? '#f3f4f6' : WHITE,
      success: signal('#10b981'),
      warning: signal('#fb923c'),
      danger: signal('#fb7185'),

      /** Nur für das Logo. */
      logoTile: WHITE,

      transparent: 'transparent',
      backdrop: 'rgba(5, 6, 9, 0.8)',

      accent,
      accentPressed: withLightness(accent, Math.max(0, lightnessOf(accent) - 0.08)),
      onAccent: contrast(accent, WHITE) >= 3 ? WHITE : '#14161d',
      accentSoft: rgba(accent, 0.14),
      accentBorder: rgba(accent, 0.35),
      accentText: tint(dark ? 0.71 : 0.42),
      accentTextSoft: tint(dark ? 0.82 : 0.38),
      // Leicht getönte Flächen: sonst blieben sie bei jeder Akzentfarbe gleich.
      miniPlayer: mix(card, accent, 0.025),
      toast: dark ? mix(own, accent, 0.075) : mix(WHITE, accent, 0.075),
      toastText: mix(text, accent, 0.11),
    },
  };
}

const shadowsFor = (accent: string, dark: boolean) =>
  ({
    card: {
      shadowColor: BLACK,
      shadowOpacity: dark ? 0.45 : 0.15,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 8 },
      elevation: dark ? 8 : 3,
    },
    accentGlow: {
      shadowColor: accent,
      shadowOpacity: 0.35,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 3 },
      elevation: 4,
    },
    logo: {
      shadowColor: accent,
      shadowOpacity: 0.3,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 2 },
      elevation: 3,
    },
  }) satisfies Record<string, ViewStyle>;

const FONT_SCALE: Record<Design['fontSize'], number> = { normal: 1, gross: 1.15, sehrgross: 1.3 };
const LYRICS_SCALE: Record<Design['lyricsSize'], number> = { klein: 0.85, normal: 1, gross: 1.25, sehrgross: 1.5 };

/** `dark` = laut Modus, Uhrzeit bzw. Handy; eine eigene Hintergrundfarbe geht vor. */
export function createTheme(design: Design, env: { dark: boolean; reduceMotion?: boolean; system?: SystemColors | null }) {
  const { dark, colors } = buildColors(design, env.dark, design.systemColors ? (env.system ?? null) : null);
  return {
    design,
    dark,
    colors,
    shadows: shadowsFor(colors.accent, dark),
    fontScale: FONT_SCALE[design.fontSize],
    lyricsScale: LYRICS_SCALE[design.lyricsSize],
    reduceMotion: design.reduceMotion ?? env.reduceMotion ?? false,
    /** Rundung eines Covers laut „Cover-Ecken“; `normal` = Standard an dieser Stelle. */
    corner: (normal: number): number => (design.corners === 'eckig' ? 0 : design.corners === 'rund' ? radius.pill : normal),
  };
}

export type Theme = ReturnType<typeof createTheme>;

/** Name der geladenen Schriftdatei (fontFiles.ts); undefined = Schrift des Handys. */
export function fontName(font: Design['font'], weight: TextStyle['fontWeight']): string | undefined {
  if (font === 'standard') return undefined;
  const w = Number(weight) || 400;
  return `${font}-${w >= 700 ? 700 : w >= 600 ? 600 : 400}`;
}

/** Schrift und Schriftgröße des Designs in fertige Stile einsetzen. Symbole (Emoji) behalten ihre Größe. */
export function typeset<T extends Record<string, object>>(styles: T, { design, fontScale }: Theme): T {
  if (design.font === 'standard' && fontScale === 1) return styles;
  return Object.fromEntries(
    Object.entries(styles).map(([name, style]) => {
      const s = style as TextStyle;
      if ((s.fontSize === undefined && s.fontWeight === undefined) || /emoji|icon$/i.test(name)) return [name, s];
      const fontFamily = fontName(design.font, s.fontWeight);
      return [
        name,
        {
          ...s,
          ...(s.fontSize !== undefined && { fontSize: s.fontSize * fontScale }),
          ...(s.lineHeight !== undefined && { lineHeight: s.lineHeight * fontScale }),
          // Jede Stärke ist eine eigene Datei; „normal“ verhindert, dass Android sie zusätzlich fettet.
          ...(fontFamily && { fontFamily, fontWeight: 'normal' }),
        },
      ];
    }),
  ) as T;
}

export interface ContrastIssue {
  message: string;
  fixLabel: string;
  fix: Partial<Design>;
}

const names = { text: 'Die Schriftfarbe', textMuted: 'Die Nebentextfarbe' } as const;

/** Schwer Lesbares im Design (WCAG: Schrift 4,5 : 1, Akzentfarbe 3 : 1) mit Vorschlag zum Beheben. */
export function contrastIssues({ design, colors, dark }: Theme): ContrastIssue[] {
  const surfaces = [colors.background, colors.card];
  const ink = dark ? WHITE : BLACK;
  const issues: ContrastIssue[] = [];
  for (const key of ['text', 'textMuted'] as const) {
    if (minContrast(colors[key], surfaces) >= 4.5) continue;
    const better = readable(colors[key], surfaces, ink);
    if (minContrast(better, surfaces) >= 4.5) {
      issues.push({ message: `${names[key]} ist auf Hintergrund oder Karten schwer lesbar.`, fixLabel: 'Lesbare Farbe übernehmen', fix: { [key]: better } });
    } else if (design.card) {
      // Heller Hintergrund mit dunklen Karten (oder umgekehrt): Dafür gibt es keine passende Schriftfarbe.
      return [{ message: 'Karten und Hintergrund sind zu verschieden: Keine Schriftfarbe ist auf beiden lesbar.', fixLabel: 'Kartenfarbe automatisch wählen', fix: { card: null } }];
    } else {
      issues.push({ message: `${names[key]} ist schwer lesbar.`, fixLabel: 'Automatisch wählen', fix: { [key]: null } });
    }
  }
  if (contrast(colors.accent, colors.background) < 2) {
    issues.push({
      message: 'Die Akzentfarbe hebt sich kaum vom Hintergrund ab.',
      fixLabel: 'Besser sichtbare Farbe übernehmen',
      fix: { accent: readable(colors.accent, [colors.background], ink, 3) },
    });
  }
  return issues;
}

/** Verlaufsfarbe aus dem Cover, so weit zum Hintergrund gemischt, dass die Schrift darauf lesbar bleibt. */
export const coverTint = ({ colors }: Theme, cover: string): string => readable(cover, [colors.textMuted, colors.text], colors.background);

/** Schallplatte im Player. */
export const vinyl = { disc: '#111114', groove: '#26262b', hole: '#e5e7eb' } as const;

/** Entdecken-Kacheln: kräftig, aber dunkel genug für weiße Schrift. */
export const tileColors = {
  red: '#be123c',
  orange: '#b4430d',
  amber: '#92560a',
  olive: '#4d6b12',
  green: '#15703c',
  teal: '#0f6b66',
  cyan: '#0e6685',
  blue: '#1d4fc4',
  indigo: '#4338ca',
  violet: '#6d28d9',
  purple: '#8a1fae',
  pink: '#b01767',
  slate: '#475569',
  overlay: 'rgba(0, 0, 0, 0.28)',
  text: '#ffffff',
} as const;

export const fonts = {
  size: {
    badge: 9,
    xs: 10,
    sm: 11,
    caption: 12,
    body: 13,
    md: 14,
    lg: 16,
    xl: 19,
    xxl: 20,
  },
  weight: {
    regular: '400' as TextStyle['fontWeight'],
    semibold: '600' as TextStyle['fontWeight'],
    bold: '700' as TextStyle['fontWeight'],
    heavy: '800' as TextStyle['fontWeight'],
  },
} as const;

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 6,
  md: 9,
  lg: 12,
  xl: 16,
  xxl: 20,
  xxxl: 28,
  /** Seitenrand der Inhalte */
  screen: 20,
} as const;

export const radius = {
  sm: 4,
  md: 9,
  lg: 13,
  xl: 15,
  tile: 11,
  sheet: 24,
  pill: 999,
} as const;

export const sizes = {
  iconButton: 38,
  logo: 40,
  trackIcon: 38,
  playButton: 34,
  icon: 19,
  tabIcon: 22,
  sectionBar: { width: 3, height: 15 },
  tabIndicator: { width: 18, height: 3 },
} as const;
