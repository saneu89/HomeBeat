import { createContext, useContext, useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';

import { setSetting } from '@/database/settingsRepo';
import { readSettingSync } from '@/database/settingsSync';

import { createTheme, type AccentId, type Theme } from './theme';

/** Einstellung „Akzentfarbe“ (Tabelle `settings`, auch in der Sicherung). */
const ACCENT_KEY = 'accent';

interface ThemeContextValue {
  theme: Theme;
  /** Wirkt sofort überall; das Versprechen gilt dem Speichern. */
  setAccent: (id: AccentId) => Promise<void>;
  /** Gespeicherte Farbe neu lesen (nach dem Wiederherstellen einer Sicherung). */
  reload: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

// Synchron gelesen, damit schon der erste Bildschirm die gewählte Farbe hat.
const loadTheme = () => createTheme(readSettingSync(ACCENT_KEY));

/** Umschließt die ganze App (RootLayout). */
export function AppThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState(loadTheme);
  return (
    <ThemeContext
      value={{
        theme,
        setAccent: (id) => {
          setTheme(createTheme(id));
          return setSetting(ACCENT_KEY, id);
        },
        reload: () => setTheme(loadTheme()),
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

/** Farben und Schatten des aktuellen Themas. */
export const useTheme = (): Theme => useThemeSettings().theme;

type Styles = Parameters<typeof StyleSheet.create>[0];

/**
 * StyleSheet, das vom Thema abhängt: `const useStyles = themedStyles(({ colors }) => ({ … }))`, in der
 * Komponente `const styles = useStyles();`. Je Thema einmal erzeugt, nicht je Komponente.
 */
export function themedStyles<T extends Styles>(create: (theme: Theme) => T & Styles): () => Readonly<T> {
  let last: { theme: Theme; styles: Readonly<T> } | undefined;
  const stylesFor = (theme: Theme) => {
    if (last?.theme !== theme) last = { theme, styles: StyleSheet.create(create(theme)) };
    return last.styles;
  };
  return function useStyles() {
    return stylesFor(useTheme());
  };
}
