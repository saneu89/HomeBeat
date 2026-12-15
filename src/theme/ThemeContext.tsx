import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Appearance, AppState, StyleSheet, useColorScheme } from 'react-native';

import { setSetting } from '@/database/settingsRepo';
import { readSettingSync } from '@/database/settingsSync';

import { DEFAULT_DESIGN, isNight, parseDesign, type Design } from './design';
import { loadFont } from './fontFiles';
import SystemModule from '../../modules/system/index';
import { createTheme, typeset, type SystemColors, type Theme } from './theme';

/** Einstellung „Darstellung“ (Tabelle `settings`, auch in der Sicherung). `accent` stammt aus der Zeit vor Paket D. */
const KEY = 'design';

interface ThemeContextValue {
  theme: Theme;
  /** Schrift geladen (oder nicht ladbar) – so lange bleibt der Startbildschirm stehen. */
  fontReady: boolean;
  /** Wirkt sofort überall; das Versprechen gilt dem Speichern. */
  setDesign: (patch: Partial<Design>) => Promise<void>;
  /** Alles zurück auf Standard. */
  resetDesign: () => Promise<void>;
  /** Gespeichertes Design neu lesen (nach dem Wiederherstellen einer Sicherung). */
  reload: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

// Synchron gelesen, damit schon der erste Bildschirm das gewählte Design hat.
const loadDesign = () => parseDesign(readSettingSync(KEY), readSettingSync('accent'));

/** null vor Android 12 und in APKs vor 0.6.0. */
export const readSystemColors = (): SystemColors | null => SystemModule?.systemColors() ?? null;

/** Laut Zeitplan dunkel; prüft jede Minute und bei der Rückkehr in die App. */
function useNight({ mode, darkFrom, darkTo }: Design): boolean {
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    if (mode !== 'time') return;
    const check = () => setHour(new Date().getHours());
    check();
    const timer = setInterval(check, 60_000);
    const sub = AppState.addEventListener('change', check);
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [mode]);
  return isNight(hour, darkFrom, darkTo);
}

/** Farben vom Handy; neu gelesen bei der Rückkehr in die App, weil sie am Hintergrundbild des Handys hängen. */
function useSystemColors(on: boolean): SystemColors | null {
  const [colors, setColors] = useState(readSystemColors);
  useEffect(() => {
    if (!on) return;
    const read = () => setColors((old) => {
      const next = readSystemColors();
      return old?.accent === next?.accent && old?.neutral === next?.neutral ? old : next;
    });
    read();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && read());
    return () => sub.remove();
  }, [on]);
  return colors;
}

/** Android-Einstellung „Animationen entfernen“. */
function useSystemReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce, () => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

/** Umschließt die ganze App (RootLayout). */
export function AppThemeProvider({ children }: { children: ReactNode }) {
  const [design, setDesignState] = useState(loadDesign);
  /** Neuester Stand, auch wenn zwei Änderungen kurz nacheinander kommen. */
  const latest = useRef(design);
  const [fontReady, setFontReady] = useState(design.font === 'standard');
  const system = useColorScheme();
  const night = useNight(design);
  const reduceMotion = useSystemReduceMotion();
  const wantDark = design.mode === 'system' ? system !== 'light' : design.mode === 'time' ? night : design.mode === 'dark';
  const systemColors = useSystemColors(design.systemColors);
  const theme = useMemo(() => createTheme(design, { dark: wantDark, reduceMotion, system: systemColors }), [design, wantDark, reduceMotion, systemColors]);

  const { font, mode } = design;
  useEffect(() => {
    loadFont(font)
      .catch(() => undefined) // dann eben in der Schrift des Handys
      .finally(() => setFontReady(true));
  }, [font]);

  // Auch Tastatur, Auswahlfenster und Navigationsleiste von Android sollen passen. „unspecified“ = wie das Handy.
  useEffect(() => Appearance.setColorScheme(mode === 'system' ? 'unspecified' : theme.dark ? 'dark' : 'light'), [mode, theme.dark]);

  const show = (next: Design) => {
    latest.current = next;
    setDesignState(next);
  };
  const save = (next: Design) => {
    show(next);
    return setSetting(KEY, JSON.stringify(next));
  };
  return (
    <ThemeContext
      value={{
        theme,
        fontReady,
        setDesign: async (patch) => {
          // Erst laden, sonst erscheint kurz die falsche Schrift.
          if (patch.font) await loadFont(patch.font);
          await save({ ...latest.current, ...patch });
        },
        resetDesign: () => save(DEFAULT_DESIGN),
        reload: () => show(loadDesign()),
      }}>
      {children}
    </ThemeContext>
  );
}

export function useThemeSettings(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('AppThemeProvider fehlt');
  return value;
}

/** Farben, Schatten und übrige Werte des aktuellen Designs. */
export const useTheme = (): Theme => useThemeSettings().theme;

type Styles = Parameters<typeof StyleSheet.create>[0];

/**
 * StyleSheet, das vom Design abhängt: `const useStyles = themedStyles(({ colors }) => ({ … }))`, in der
 * Komponente `const styles = useStyles();`. Je Design einmal erzeugt, nicht je Komponente. Schriftart und
 * Schriftgröße setzt `typeset` hier für alle ein – Schriftstile deshalb immer so anlegen, nie direkt im JSX.
 */
export function themedStyles<T extends Styles>(create: (theme: Theme) => T & Styles): () => Readonly<T> {
  let last: { theme: Theme; styles: Readonly<T> } | undefined;
  const stylesFor = (theme: Theme) => {
    if (last?.theme !== theme) last = { theme, styles: StyleSheet.create(typeset(create(theme) as Record<string, object>, theme) as T & Styles) };
    return last.styles;
  };
  return function useStyles() {
    return stylesFor(useTheme());
  };
}
