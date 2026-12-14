import { setSetting } from '@/database/settingsRepo';
import { readSettingSync } from '@/database/settingsSync';

/** Einstellungen unter „Wiedergabe & Sound“ (settings-Schlüssel `playback`, auch in der Sicherung). */
export interface PlaybackSettings {
  /** An = andere Apps (TikTok, Instagram …) pausieren HomeBeat nicht; Anrufe trotzdem (AudioPlayerService). */
  mixWithOthers: boolean;
}

export const PLAYBACK_KEY = 'playback';
const DEFAULTS: PlaybackSettings = { mixWithOthers: false };

/** Synchron, weil der Player beim Start damit eingerichtet wird. */
export function loadPlaybackSettings(): PlaybackSettings {
  try {
    return { ...DEFAULTS, ...JSON.parse(readSettingSync(PLAYBACK_KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
}

export function savePlaybackSettings(s: PlaybackSettings): Promise<void> {
  return setSetting(PLAYBACK_KEY, JSON.stringify(s));
}
