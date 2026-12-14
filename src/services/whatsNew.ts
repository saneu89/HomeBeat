import { CHANGELOG, type ChangelogEntry } from '@/config/changelog';
import { getSetting, setSetting } from '@/database/settingsRepo';

import { remoteConfig } from './RemoteConfigService';

const SEEN_KEY = 'changelogSeen';
const NEWS_KEY = 'newsSeen';

/**
 * Einträge seit dem zuletzt gesehenen (neueste zuerst). Noch nie gesehen (neue Installation oder erste Fassung
 * mit diesem Fenster) → nur der neueste, sonst stünde der ganze Verlauf im Fenster.
 */
export function unseenEntries(changelog: readonly ChangelogEntry[], seenId: string | null): ChangelogEntry[] {
  const i = seenId ? changelog.findIndex((e) => e.id === seenId) : -1;
  return i >= 0 ? changelog.slice(0, i) : changelog.slice(0, 1);
}

export interface WhatsNew {
  entries: ChangelogEntry[];
  /** Mitteilung aus der Fern-Konfiguration (`news`), einmalig. */
  news?: { id: string; text: string };
}

/** Was das Fenster „Was ist neu in HomeBeat“ zeigen soll; null = nichts Neues. */
export async function pendingWhatsNew(): Promise<WhatsNew | null> {
  const entries = unseenEntries(CHANGELOG, await getSetting(SEEN_KEY));
  const news = remoteConfig().news;
  const freshNews = news && (await getSetting(NEWS_KEY)) !== news.id ? news : undefined;
  return entries.length > 0 || freshNews ? { entries, news: freshNews } : null;
}

/** „Alles klar“: bis zum nächsten Eintrag bzw. zur nächsten Mitteilung nicht mehr zeigen. */
export async function markWhatsNewSeen(seen: WhatsNew): Promise<void> {
  if (CHANGELOG[0]) await setSetting(SEEN_KEY, CHANGELOG[0].id);
  if (seen.news) await setSetting(NEWS_KEY, seen.news.id);
}
