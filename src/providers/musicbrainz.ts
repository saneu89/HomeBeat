import { fetchJson } from '@/services/streams/fetchUtils';
import { foldText } from '@/services/matching';
import { makeItemId, type UnifiedItem } from '@/types/UnifiedItem';

/**
 * MusicBrainz (freie Musikdatenbank, ohne Schlüssel) – nur für angekündigte Veröffentlichungen.
 * Erlaubt ist eine Anfrage je Sekunde. User-Agent bewusst neutral, ohne App-Namen.
 */
const API = 'https://musicbrainz.org/ws/2/release-group';
const HEADERS = { 'User-Agent': 'release-checker/1.0' };
const NAMES_PER_REQUEST = 25;
/** Bei Andrang antwortet der Dienst mit 503, kurz danach klappt es meist. */
const ATTEMPTS = 4;
const PAUSE_MS = 1500;

const pause = () => new Promise((r) => setTimeout(r, PAUSE_MS));

interface MbReleaseGroup {
  id: string;
  title: string;
  'primary-type'?: string;
  'first-release-date'?: string;
  'artist-credit'?: { artist: { name: string } }[];
}

export interface UpcomingRelease {
  item: UnifiedItem;
  date: string;
  kind: 'Album' | 'Single' | 'EP';
}

async function search(query: string): Promise<MbReleaseGroup[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      const url = `${API}?query=${encodeURIComponent(query)}&limit=100&fmt=json`;
      return (await fetchJson<{ 'release-groups'?: MbReleaseGroup[] }>(url, { headers: HEADERS, timeoutMs: 15_000 }))['release-groups'] ?? [];
    } catch (e) {
      if (attempt === ATTEMPTS || !(e instanceof Error && e.message.includes('HTTP 503'))) throw e;
      await pause();
    }
  }
}

/** Angekündigtes dieser Künstler mit genauem Datum zwischen `from` und `to` (JJJJ-MM-TT). */
export async function musicbrainzUpcoming(names: string[], from: string, to: string): Promise<UpcomingRelease[]> {
  const wanted = new Set(names.map(foldText));
  const out: UpcomingRelease[] = [];
  for (let i = 0; i < names.length; i += NAMES_PER_REQUEST) {
    if (i > 0) await pause();
    const artists = names.slice(i, i + NAMES_PER_REQUEST).map((n) => `artist:"${n.replace(/["\\]/g, '\\$&')}"`);
    const query = `firstreleasedate:[${from} TO ${to}] AND (${artists.join(' OR ')})`;
    for (const g of await search(query)) {
      const artist = g['artist-credit']?.[0]?.artist.name ?? '';
      const date = g['first-release-date'] ?? '';
      const kind = g['primary-type'];
      // Die Suche trifft auch Zweitnamen anderer Künstler; ein Datum ohne Tag taugt nicht für „in 5 Tagen“.
      if (!wanted.has(foldText(artist)) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < from) continue;
      if (kind !== 'Album' && kind !== 'Single' && kind !== 'EP') continue;
      out.push({
        item: {
          id: makeItemId('import', `musicbrainz:${g.id}`),
          type: 'album',
          title: g.title,
          artist,
          artworkUrl: `https://coverartarchive.org/release-group/${g.id}/front-500`,
          source: 'import',
          isLive: false,
          isExplicit: false,
        },
        date,
        kind,
      });
    }
  }
  return out;
}
