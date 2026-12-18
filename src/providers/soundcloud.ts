import { getSecret } from '@/config/keys';
import { getSetting, setSetting } from '@/database/settingsRepo';
import { fetchWithTimeout } from '@/services/streams/fetchUtils';
import { makeItemId, parseItemId, type UnifiedItem } from '@/types/UnifiedItem';

import type { MusicProvider, SearchOptions } from './MusicProvider';

/**
 * SoundCloud über die Schnittstelle der eigenen Webseite (api-v2, geprüft 18.12.2026). Die `client_id` steht in der Startseite,
 * wird gespeichert und bei 401/403 einmal neu geholt; ein eingetragener SOUNDCLOUD_CLIENT_ID geht vor, solange er angenommen wird.
 * Nie gespielt werden Hörproben (`policy: SNIP`, `snipped`) und kopiergeschützte Fassungen (`*-encrypted-hls`) – damit fallen
 * viele Songs großer Labels weg.
 */
const SITE = 'https://soundcloud.com/';
const API = 'https://api-v2.soundcloud.com';
const SETTING = 'soundcloudClientId';
/** Die mobile Seite ist anders aufgebaut. */
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface ScTranscoding {
  url: string;
  preset?: string;
  snipped?: boolean;
  format?: { protocol?: string; mime_type?: string };
}

interface ScTrack {
  id: number;
  title: string;
  duration: number; // ms, bei Hörproben 30000
  full_duration?: number;
  user?: { username?: string };
  artwork_url?: string | null;
  policy?: string;
  streamable?: boolean;
  track_authorization?: string;
  publisher_metadata?: { isrc?: string; explicit?: boolean } | null;
  media?: { transcodings?: ScTranscoding[] };
}

let clientId: Promise<string> | null = null;
/** Nicht bei jeder Ablehnung die Startseite laden, eine 403 kann auch am Song liegen. */
const RENEW_MS = 5 * 60_000;
let renewedAt = 0;

const clientIdIn = (text: string) => /"hydratable":"apiClient","data":\{"id":"(\w{32})"/.exec(text)?.[1] ?? /client_id\s*[:=]\s*"(\w{32})"/.exec(text)?.[1];

async function text(url: string, signal?: AbortSignal): Promise<string> {
  const res = await fetchWithTimeout(url, { headers: { 'User-Agent': DESKTOP_UA }, signal });
  if (!res.ok) throw new Error(`SoundCloud: HTTP ${res.status} beim Ermitteln der client_id`);
  return res.text();
}

/** Aus der Startseite, sonst aus ihren Skripten (das letzte zuerst, dort stand sie bisher). */
async function findClientId(): Promise<string> {
  const html = await text(SITE);
  let id = clientIdIn(html);
  const scripts = [...html.matchAll(/<script[^>]+src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)].map((m) => m[1]).reverse();
  for (const url of scripts) {
    if (id) break;
    id = clientIdIn(await text(url));
  }
  if (!id) throw new Error('SoundCloud: client_id nicht gefunden');
  await setSetting(SETTING, id).catch(() => undefined);
  return id;
}

function getClientId(): Promise<string> {
  clientId ??= (async () => getSecret('SOUNDCLOUD_CLIENT_ID') ?? (await getSetting(SETTING).catch(() => null)) ?? findClientId())().catch((e: unknown) => {
    clientId = null;
    throw e;
  });
  return clientId;
}

async function api<T>(url: string, signal?: AbortSignal): Promise<T> {
  const request = (id: string) => fetchWithTimeout(`${url}${url.includes('?') ? '&' : '?'}client_id=${id}`, { signal });
  const id = await getClientId();
  let res = await request(id);
  if (res.status === 401 || res.status === 403) {
    // Nur einmal neu holen, auch wenn mehrere Abrufe gleichzeitig abgelehnt werden.
    if ((await getClientId()) === id && Date.now() - renewedAt > RENEW_MS) {
      renewedAt = Date.now();
      clientId = findClientId();
      clientId.catch(() => (clientId = null));
    }
    const renewed = await getClientId();
    if (renewed !== id) {
      res.body?.cancel().catch(() => undefined);
      res = await request(renewed);
    }
  }
  if (!res.ok) throw new Error(`SoundCloud: HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** Frei abspielbare Fassungen in voller Länge, beste zuerst; eine einzelne MP3-Datei geht vor, weil sie sich herunterladen lässt. */
function playable(t: ScTrack): ScTranscoding[] {
  if (t.streamable === false || t.policy === 'SNIP' || t.policy === 'BLOCK' || (t.full_duration && t.duration < t.full_duration * 0.9)) return [];
  const rank = (x: ScTranscoding) => (x.format?.protocol === 'progressive' ? 0 : x.preset === 'aac_160k' ? 1 : x.preset?.startsWith('mp3') ? 2 : x.preset?.startsWith('aac') ? 3 : 4);
  return (t.media?.transcodings ?? []).filter((x) => !x.snipped && (x.format?.protocol === 'progressive' || x.format?.protocol === 'hls')).sort((a, b) => rank(a) - rank(b));
}

function mapTrack(t: ScTrack): UnifiedItem {
  return {
    id: makeItemId('sc', String(t.id)),
    type: 'track',
    source: 'sc',
    title: t.title,
    artist: t.user?.username ?? '',
    durationSec: t.duration ? Math.round(t.duration / 1000) : undefined,
    artworkUrl: t.artwork_url?.replace('-large.', '-t500x500.') ?? undefined,
    isLive: false,
    isExplicit: !!t.publisher_metadata?.explicit,
    isrc: t.publisher_metadata?.isrc || undefined,
  };
}

export const soundcloudProvider: MusicProvider = {
  id: 'sc',
  name: 'SoundCloud',
  supportedTypes: ['track'],
  canResolveMatches: true,
  isAvailable: () => true,

  async search(query: string, options?: SearchOptions): Promise<UnifiedItem[]> {
    const data = await api<{ collection?: ScTrack[] }>(`${API}/search/tracks?q=${encodeURIComponent(query)}&limit=${options?.limit ?? 20}`, options?.signal);
    return (data.collection ?? []).filter((t) => playable(t).length > 0).map(mapTrack);
  },

  streamAttempts(item) {
    const { nativeId } = parseItemId(item.id);
    return [
      {
        key: 'sc',
        resolve: async (signal?: AbortSignal) => {
          const track = await api<ScTrack>(`${API}/tracks/${encodeURIComponent(nativeId)}`, signal);
          const versions = playable(track);
          if (versions.length === 0) throw new Error('SoundCloud: nur Hörprobe oder kopiergeschützt');
          let error: unknown;
          // Nicht jede genannte Fassung gibt es wirklich (abr_sq: 404).
          for (const v of versions) {
            try {
              const auth = track.track_authorization ? `?track_authorization=${encodeURIComponent(track.track_authorization)}` : '';
              const { url } = await api<{ url?: string }>(v.url + auth, signal);
              if (!url) throw new Error('SoundCloud: keine Adresse erhalten');
              const hls = v.format?.protocol === 'hls';
              const kbps = Number(/_(\d+)k/.exec(v.preset ?? '')?.[1]) || (v.preset?.startsWith('mp3') ? 128 : undefined);
              return {
                url,
                mimeType: hls ? 'application/x-mpegURL' : 'audio/mpeg',
                bitrateKbps: kbps,
                codec: v.preset?.startsWith('aac') ? 'aac' : v.preset?.startsWith('mp3') ? 'mp3' : undefined,
                source: 'sc' as const,
                via: 'SoundCloud',
                isLocal: false,
                durationSec: track.duration / 1000,
                expiresAt: Date.now() + 60 * 60 * 1000, // gilt 2 Stunden
              };
            } catch (e) {
              signal?.throwIfAborted();
              error = e;
            }
          }
          throw error;
        },
      },
    ];
  },
};
