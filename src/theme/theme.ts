/**
 * Einzige Quelle für Farben, Schriften, Abstände, Rundungen und Schatten.
 * Werte stammen aus homebeat-ui-v8.html. Keine Farbwerte außerhalb dieser Datei.
 *
 * Farben und Schatten hängen von der Akzentfarbe ab und kommen deshalb nur über `useTheme()` bzw.
 * `themedStyles()` (ThemeContext.tsx) in die Oberfläche; Abstände, Schriften usw. sind fest.
 */
import { Platform, type TextStyle, type ViewStyle } from 'react-native';

/** Farben, die nicht von der Akzentfarbe abhängen. */
const BASE_COLORS = {
  background: '#0c0d12',
  card: '#161821',
  cardPressed: '#1e212d',
  border: '#252836',
  field: '#0e1017',
  navBar: '#0a0b0f',
  iconTile: '#212432',
  track: '#2a2f3f',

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

/** Deckende Mischung zweier Farben; `share` = Anteil der zweiten. */
const mix = (from: string, to: string, share: number) =>
  `#${[1, 3, 5]
    .map((i) => {
      const [x, y] = [from, to].map((hex) => parseInt(hex.slice(i, i + 2), 16));
      return Math.round(x + (y - x) * share).toString(16).padStart(2, '0');
    })
    .join('')}`;

function accentColors({ base, pressed, text, textSoft }: (typeof ACCENT_BASES)[AccentId]) {
  return {
    headerTint: rgba(base, 0.07),
    accent: base,
    accentPressed: pressed,
    accentSoft: rgba(base, 0.14),
    accentBorder: rgba(base, 0.35),
    accentGlow: rgba(base, 0.25),
    accentText: text,
    accentTextSoft: textSoft,
    playerGlow: rgba(base, 0.12),
    // Leicht getönte Flächen: sonst blieben sie bei jeder Akzentfarbe rötlich.
    miniPlayer: mix(BASE_COLORS.card, base, 0.025),
    toast: mix(BASE_COLORS.background, base, 0.075),
    toastText: mix(BASE_COLORS.onAccent, base, 0.11),
  };
}

const shadowsFor = (accent: string) =>
  ({
    card: {
      shadowColor: '#000000',
      shadowOpacity: 0.45,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 8 },
      elevation: 8,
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

/** Unbekannte oder fehlende Auswahl → Rot. */
export function createTheme(accentId?: string | null) {
  const id: AccentId = accentId && Object.hasOwn(ACCENT_BASES, accentId) ? (accentId as AccentId) : 'rot';
  const colors = { ...BASE_COLORS, ...accentColors(ACCENT_BASES[id]) };
  return { accentId: id, colors, shadows: shadowsFor(colors.accent) };
}

export type Theme = ReturnType<typeof createTheme>;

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
