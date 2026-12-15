import { router } from 'expo-router';

import { findLibraryTracks } from '@/database/libraryRepo';
import { deezerSuggest } from '@/providers/deezer';
import { getProvider } from '@/providers';
import { makeItemId, type UnifiedItem } from '@/types/UnifiedItem';

import { searchLocalMusic } from './localMusic';
import { normalizeQuery, normalizeText, primaryArtist } from './matching';
import { allowedItems, playbackSettings } from './playbackSettings';
import { buildSuggestions, type Suggestion } from './suggestions';
import { toast } from './toastStore';

/**
 * SuggestionService (Master-Prompt v8.8): Vorschläge aus der eigenen Bibliothek, den Dateien auf dem Handy, YouTube Music
 * (Text-Vervollständigung + Künstler/Songs/Alben) und Deezer, gleichzeitig abgefragt, 60 s zwischengespeichert.
 * Eine ausgefallene Quelle fällt still weg.
 * Nicht eingebaut: letzte Suchen (eigene Tabelle + „Private Sitzung“, kommt mit Phase 4/6).
 */
const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { at: number; result: Suggestion[] }>();

/** Künstler aus Bibliotheks-Songs (ohne eigene ID: Quelle „local“ nur als Kennzeichen, wird nie gespeichert). */
function libraryArtists(tracks: UnifiedItem[]): UnifiedItem[] {
  const seen = new Map<string, UnifiedItem>();
  for (const t of tracks) {
    const name = t.artist.split(/,|;|\s+&\s+|\s+feat\.?\s+|\s+ft\.?\s+/i)[0]?.trim();
    if (name && !seen.has(name.toLowerCase())) {
      seen.set(name.toLowerCase(), { id: makeItemId('local', `artist:${name}`), type: 'artist', title: name, artist: '', source: 'local', isLive: false, isExplicit: false, artworkUrl: undefined });
    }
  }
  return [...seen.values()];
}

const settle = <T>(p: Promise<T>, fallback: T) => p.catch(() => fallback);

export async function getSuggestions(query: string, signal: AbortSignal): Promise<Suggestion[]> {
  const key = normalizeQuery(query);
  const { hideExplicit, offlineMode } = playbackSettings.get();
  const cacheKey = `${key}|${hideExplicit}|${offlineMode}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.result;

  const longestWord = key.split(/\s+/).sort((a, b) => b.length - a.length)[0] ?? key;
  const [library, local, yt, deezer] = await Promise.all([
    settle(findLibraryTracks(longestWord), []),
    searchLocalMusic(longestWord),
    settle(getProvider('yt')?.suggest?.(key, signal) ?? Promise.resolve(undefined), undefined),
    settle(deezerSuggest(key, signal), []),
  ]);
  signal.throwIfAborted();
  const result = buildSuggestions(key, {
    items: [...libraryArtists([...library, ...local]), ...library, ...local, ...allowedItems([...(yt?.items ?? []), ...deezer])],
    texts: yt?.texts ?? [],
  });
  cache.set(cacheKey, { at: Date.now(), result });
  return result;
}

/** Künstlerseite öffnen, gleich aus welcher Quelle der Eintrag stammt; false = keine gefunden. */
export async function openArtist(artist: UnifiedItem): Promise<boolean> {
  if (!artist.id.startsWith('yt:')) {
    const found = await openArtistByName(artist.title);
    if (!found) toast.show(`Keine Künstlerseite zu „${artist.title}“ gefunden.`);
    return found;
  }
  router.push({ pathname: '/artist/[id]', params: { id: artist.id, name: artist.title } });
  return true;
}

/**
 * Künstler ohne YouTube-Kanal (aus Deezer, der Bibliothek oder dem Lang-Drück-Menü) öffnen: passenden YouTube-Music-Künstler
 * suchen und seine Seite öffnen. Gibt false zurück, wenn keiner gleich heißt (dann volle Suche).
 */
export async function openArtistByName(name: string): Promise<boolean> {
  const results = await getProvider('yt')?.search(name, { types: ['artist'], limit: 5 }).catch(() => []);
  // Erst der volle Name („Simon & Garfunkel“), dann der erste Künstler („Ed Sheeran, Beyoncé“).
  const named = (wanted: string) => results?.find((a) => a.type === 'artist' && normalizeText(a.title) === wanted);
  const match = named(normalizeText(name)) ?? named(primaryArtist(name));
  if (!match) return false;
  router.push({ pathname: '/artist/[id]', params: { id: match.id, name: match.title } });
  return true;
}
