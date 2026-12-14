/**
 * Einzige Quelle für Farben, Schriften, Abstände, Rundungen und Schatten.
 * Werte stammen aus homebeat-ui-v8.html. Keine Farbwerte außerhalb dieser Datei.
 */
import { Platform, type TextStyle, type ViewStyle } from 'react-native';

export const colors = {
  background: '#0c0d12',
  card: '#161821',
  cardPressed: '#1e212d',
  border: '#252836',
  field: '#0e1017',
  navBar: '#0a0b0f',
  iconTile: '#212432',
  track: '#2a2f3f',
  headerTint: 'rgba(225, 29, 72, 0.07)',

  accent: '#e11d48',
  accentPressed: '#be123c',
  accentSoft: 'rgba(225, 29, 72, 0.14)',
  accentBorder: 'rgba(225, 29, 72, 0.35)',
  accentGlow: 'rgba(225, 29, 72, 0.25)',
  accentText: '#fb7185',
  accentTextSoft: '#fda4af',

  text: '#f3f4f6',
  textMuted: '#9ca3af',
  onAccent: '#ffffff',
  success: '#10b981',
  warning: '#fb923c',
  danger: '#fb7185',

  /** Nur für das Logo. */
  logoRed: '#b30000',
  logoTile: '#ffffff',

  transparent: 'transparent',
  toast: '#1c1218',
  toastText: '#ffe4e6',
  miniPlayer: '#1b1923',
  playerGlow: 'rgba(225, 29, 72, 0.12)',
  backdrop: 'rgba(5, 6, 9, 0.8)',
  sheet: '#151822',
} as const;

/** Wählbare Akzentfarben (Einstellungen → Darstellung). Hauptton, gedrückt, Schrift, Schrift hell – alle mit weißer Schrift lesbar. */
const ACCENT_BASES = {
  rot: { label: 'Rot', base: '#e11d48', pressed: '#be123c', text: '#fb7185', textSoft: '#fda4af' },
  orange: { label: 'Orange', base: '#ea580c', pressed: '#c2410c', text: '#fb923c', textSoft: '#fdba74' },
  gruen: { label: 'Grün', base: '#059669', pressed: '#047857', text: '#34d399', textSoft: '#6ee7b7' },
  tuerkis: { label: 'Türkis', base: '#0891b2', pressed: '#0e7490', text: '#22d3ee', textSoft: '#67e8f9' },
  blau: { label: 'Blau', base: '#2563eb', pressed: '#1d4ed8', text: '#60a5fa', textSoft: '#93c5fd' },
  violett: { label: 'Violett', base: '#7c3aed', pressed: '#6d28d9', text: '#a78bfa', textSoft: '#c4b5fd' },
  pink: { label: 'Pink', base: '#db2777', pressed: '#be185d', text: '#f472b6', textSoft: '#f9a8d4' },
} as const;

export type AccentId = keyof typeof ACCENT_BASES;
export const ACCENTS = Object.entries(ACCENT_BASES).map(([id, a]) => ({ id: id as AccentId, label: a.label, color: a.base }));

const rgba = (hex: string, alpha: number) =>
  `rgba(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)}, ${alpha})`;

/**
 * Setzt die Akzentfarbe. Nur beim Start aufrufen (src/theme/applyAccent.ts), bevor Bildschirme ihre Styles anlegen –
 * die StyleSheets lesen `colors` einmalig; eine neue Wahl wirkt deshalb erst nach einem Neustart.
 */
export function applyAccent(id: string | null): void {
  const a = ACCENT_BASES[id as AccentId];
  if (!a) return;
  Object.assign(colors as Record<keyof typeof colors, string>, {
    headerTint: rgba(a.base, 0.07),
    accent: a.base,
    accentPressed: a.pressed,
    accentSoft: rgba(a.base, 0.14),
    accentBorder: rgba(a.base, 0.35),
    accentGlow: rgba(a.base, 0.25),
    accentText: a.text,
    accentTextSoft: a.textSoft,
    playerGlow: rgba(a.base, 0.12),
  });
}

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
} as const;

export const fonts = {
  family: Platform.select({ ios: 'System', android: 'sans-serif', default: 'System' }),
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

export const shadows: Record<'card' | 'accentGlow' | 'logo', ViewStyle> = {
  card: {
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  accentGlow: {
    shadowColor: colors.accent,
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  logo: {
    shadowColor: colors.accent,
    shadowOpacity: 0.3,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
};

export const theme = { colors, fonts, spacing, radius, sizes, shadows } as const;
export type Theme = typeof theme;
