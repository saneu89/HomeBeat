// Wird in index.ts vor allen Bildschirmen geladen: gespeicherte Akzentfarbe in `colors` übernehmen.
import { readSettingSync } from '@/database/settingsSync';

import { applyAccent } from './theme';

export const ACCENT_KEY = 'accent';

applyAccent(readSettingSync(ACCENT_KEY));
