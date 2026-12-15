import { toast } from '@/services/toastStore';
import type { Design } from '@/theme/design';
import { useThemeSettings } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';

/** Design ändern; Fehler beim Speichern erscheinen als Meldung. */
export function useSaveDesign() {
  const { setDesign } = useThemeSettings();
  return (patch: Partial<Design>): void => {
    // Eine selbst gewählte Akzentfarbe ersetzt die Farben vom Handy.
    setDesign(patch.accent ? { ...patch, systemColors: false } : patch).catch((e: unknown) => toast.show(`Speichern fehlgeschlagen: ${errorText(e)}`, 4000));
  };
}
