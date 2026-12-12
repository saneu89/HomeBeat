import { RADIO_COUNTRIES, RADIO_GENRES, RADIO_LANGUAGES, RADIO_ORDERS, type StationOrder } from '@/config/radio';
import { getSetting, setSetting } from '@/database/settingsRepo';
import { NO_FILTER, type StationFilter } from '@/providers/radiobrowser';

/** Filter und Sortierung des Radio-Tabs; bleiben nach einem Neustart erhalten (der Suchtext nicht). */
export type RadioFilter = Omit<StationFilter, 'name'>;
export interface RadioView {
  filter: RadioFilter;
  order: StationOrder;
}

const { name: _name, ...noFilter } = NO_FILTER;
export const DEFAULT_FILTER: RadioFilter = { ...noFilter, country: 'DE' };
export const DEFAULT_VIEW: RadioView = { filter: DEFAULT_FILTER, order: 'name' };

const KEY = 'radioView';

/** Gespeicherte Ansicht lesen; unbekannte Werte (ältere App-Fassung, entfallenes Genre) fallen auf den Standard zurück. */
export function parseRadioView(raw: string | null): RadioView {
  if (!raw) return DEFAULT_VIEW;
  try {
    const { filter: f = {}, order } = JSON.parse(raw) as { filter?: Partial<RadioFilter>; order?: StationOrder };
    return {
      filter: {
        country: RADIO_COUNTRIES.find((c) => c.code === f.country)?.code ?? DEFAULT_FILTER.country,
        tags: RADIO_GENRES.map((g) => g.tag).filter((t) => Array.isArray(f.tags) && f.tags.includes(t)),
        language: RADIO_LANGUAGES.find((l) => l.language === f.language)?.language ?? '',
        popular: f.popular === true,
        highQuality: f.highQuality === true,
        favoritesOnly: f.favoritesOnly === true,
      },
      order: RADIO_ORDERS.find((o) => o.order === order)?.order ?? DEFAULT_VIEW.order,
    };
  } catch {
    return DEFAULT_VIEW;
  }
}

export const loadRadioView = () => getSetting(KEY).then(parseRadioView, () => DEFAULT_VIEW);
export const saveRadioView = (view: RadioView) => setSetting(KEY, JSON.stringify(view));

/** Aktive Filter für die Chips; `without` = Filter nach dem Entfernen dieses Chips. */
export function activeFilters(f: RadioFilter): { key: string; label: string; without: RadioFilter }[] {
  const chips: { key: string; label: string; without: RadioFilter }[] = [];
  const add = (key: string, label: string, change: Partial<RadioFilter>) => chips.push({ key, label, without: { ...f, ...change } });
  if (f.country) add('country', RADIO_COUNTRIES.find((c) => c.code === f.country)?.label ?? f.country, { country: '' });
  for (const g of RADIO_GENRES) if (f.tags.includes(g.tag)) add(g.tag, g.label, { tags: f.tags.filter((t) => t !== g.tag) });
  if (f.language) add('language', RADIO_LANGUAGES.find((l) => l.language === f.language)?.label ?? f.language, { language: '' });
  if (f.popular) add('popular', 'Beliebt', { popular: false });
  if (f.highQuality) add('highQuality', 'Ab 128 kbps', { highQuality: false });
  if (f.favoritesOnly) add('favoritesOnly', 'Lieblingssender', { favoritesOnly: false });
  return chips;
}
