import { Constants, type Types } from 'youtubei.js';

import { noteClientSuccess, orderedClients } from './clients';
import { getInnertube, resetInnertube } from './innertube';
import { getPoToken, resetPoToken } from './poToken';

import { assertStreamReadable } from '@/services/streams/fetchUtils';
import { pickFormat, splitMime } from '@/services/streams/quality';
import type { ResolvedStream, StreamAttempt, StreamQuality } from '@/services/streams/types';

const BROWSER_UA =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

function userAgentFor(client: Types.InnerTubeClient): string {
  const entry = (Constants.CLIENTS as Record<string, { USER_AGENT?: string } | undefined>)[client];
  return entry?.USER_AGENT ?? BROWSER_UA;
}

/** Maximale Gültigkeit im Cache; YouTube-URLs gelten ca. 6 h, wir nehmen sie nur kurz. */
const MAX_TTL_MS = 30 * 60 * 1000;

async function resolveWithClient(
  videoId: string,
  client: Types.InnerTubeClient,
  quality: Exclude<StreamQuality, 'auto'>,
  signal?: AbortSignal,
): Promise<ResolvedStream> {
  const yt = await getInnertube();
  signal?.throwIfAborted();
  // YTMUSIC braucht den PO-Token in der Player-Anfrage UND als &pot= an der URL (nur &pot= → 403 ab ~1 MB; geprüft 25.11.2026).
  let poToken: string | undefined;
  if (client === 'YTMUSIC') {
    try {
      poToken = await getPoToken(videoId);
    } catch (e) {
      throw new Error(`YouTube (${client}): kein PO-Token – ${e instanceof Error ? e.message : String(e)}`);
    }
    signal?.throwIfAborted();
  }
  const info = poToken
    ? await yt.music.getInfo(videoId, { po_token: poToken })
    : await yt.getBasicInfo(videoId, { client });
  signal?.throwIfAborted();

  const status = info.playability_status;
  if (status && status.status !== 'OK') {
    throw new Error(`YouTube (${client}): ${status.status}${status.reason ? ` – ${status.reason}` : ''}`);
  }
  const sd = info.streaming_data;
  if (!sd) throw new Error(`YouTube (${client}): keine Streaming-Daten`);

  const live = sd.hls_manifest_url && (info.basic_info.is_live ?? false);
  if (live && sd.hls_manifest_url) {
    return {
      url: sd.hls_manifest_url,
      mimeType: 'application/x-mpegURL',
      source: 'yt',
      via: `YouTube (${client})`,
      isLocal: false,
      expiresAt: Date.now() + MAX_TTL_MS,
    };
  }

  const audio = sd.adaptive_formats
    .filter((f) => f.has_audio && !f.has_video)
    .map((f) => {
      const { mime, codec } = splitMime(f.mime_type);
      return { format: f, mimeType: mime, codec, bitrateKbps: Math.round((f.average_bitrate ?? f.bitrate) / 1000) };
    });
  const chosen = pickFormat(audio, quality);
  if (!chosen) throw new Error(`YouTube (${client}): keine passende Audio-Variante`);

  let url = await chosen.format.decipher(yt.session.player);
  if (!url) throw new Error(`YouTube (${client}): Stream-URL konnte nicht entschlüsselt werden`);
  if (poToken) {
    url += `&pot=${encodeURIComponent(poToken)}`;
    // Diagnose: Token ins Protokoll, damit er sich außerhalb des Handys gegenprüfen lässt (an die Video-ID gebunden, kurzlebig).
    try {
      await assertStreamReadable(url, { 'User-Agent': userAgentFor(client) }, signal);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(`${msg} (Video ${videoId}, itag ${chosen.format.itag}, PO-Token ${poToken.length} Zeichen: ${poToken})`);
    }
  }

  const expires = sd.expires instanceof Date ? sd.expires.getTime() - 60_000 : Date.now() + MAX_TTL_MS;
  return {
    url,
    headers: { 'User-Agent': userAgentFor(client) },
    mimeType: chosen.mimeType,
    codec: chosen.codec,
    bitrateKbps: chosen.bitrateKbps,
    loudnessDb: chosen.format.loudness_db,
    source: 'yt',
    via: `YouTube (${client})`,
    isLocal: false,
    expiresAt: Math.min(expires, Date.now() + MAX_TTL_MS),
  };
}

async function resolveAndNote(
  videoId: string,
  client: Types.InnerTubeClient,
  quality: Exclude<StreamQuality, 'auto'>,
  signal?: AbortSignal,
): Promise<ResolvedStream> {
  const stream = await resolveWithClient(videoId, client, quality, signal);
  // Der StreamResolver prüft danach nochmals ab 2 MB; ohne PO-Token (alle außer YTMUSIC) hier vorab, damit nur wirklich lesbare Clients nach vorn rücken.
  if (client !== 'YTMUSIC' && !/mpegurl/i.test(stream.mimeType ?? '')) await assertStreamReadable(stream.url, stream.headers, signal);
  noteClientSuccess(client);
  return stream;
}

/** Frische Sitzung (Player-Code) und PO-Token höchstens alle 10 Minuten – sonst zahlt bei gesperrtem YouTube jeder Song die Wartezeit. */
const REFRESH_INTERVAL_MS = 10 * 60 * 1000;
let lastRefresh = 0;

/**
 * Ausweichstufen für YouTube direkt: ein Versuch pro Client-Typ (Reihenfolge aus clients.ts,
 * zuletzt erfolgreicher zuerst), danach einmal mit frischem Player-Code und PO-Token.
 */
export function youtubeDirectAttempts(videoId: string, quality: Exclude<StreamQuality, 'auto'>): StreamAttempt[] {
  const clients = orderedClients();
  return [
    ...clients.map((client) => ({
      key: `yt-direct:${client}`,
      resolve: (signal?: AbortSignal) => resolveAndNote(videoId, client, quality, signal),
    })),
    {
      key: 'yt-direct:frisch',
      resolve: async (signal?: AbortSignal) => {
        if (Date.now() - lastRefresh < REFRESH_INTERVAL_MS) {
          throw new Error('Player-Code und PO-Token wurden vor weniger als 10 Minuten erneuert – übersprungen');
        }
        lastRefresh = Date.now();
        resetInnertube();
        resetPoToken();
        return resolveAndNote(videoId, clients[0], quality, signal);
      },
    },
  ];
}
