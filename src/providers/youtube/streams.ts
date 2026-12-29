import { Constants, type Types } from 'youtubei.js';

import { noteClientSuccess, orderedClients } from './clients';
import { getInnertube, resetInnertube } from './innertube';
import { ensureMinter, getPoToken, resetPoToken } from './poToken';

import { assertStreamReadable } from '@/services/streams/fetchUtils';
import { notePoToken } from '@/services/playbackStats';
import { HOST_UNREACHABLE, isTooShort, serverAnswered } from '@/services/streams/health';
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

/** Sitzung und Minter schon beim App-Start holen, damit der erste Song nicht darauf wartet. */
export function warmUpYouTube(): void {
  getInnertube().catch(() => undefined);
  ensureMinter().catch(() => undefined);
}

/**
 * Andere Server für dieselbe Datei: zuerst der zweite, den YouTube in der Adresse selbst nennt (`mn`, `fvip`), dann der Verteiler.
 * Der Verteiler leitet oft auf denselben Server zurück (gemessen 18.12.2026), deshalb nur als zweites.
 */
export function otherHosts(url: string): string[] {
  const { host, searchParams } = new URL(url);
  const second = searchParams.get('mn')?.split(',')[1];
  const hosts = [second && /^[\w-]+$/.test(second) ? `rr${Number(searchParams.get('fvip')) || 1}---${second}.googlevideo.com` : '', 'redirector.googlevideo.com'];
  return host.endsWith('.googlevideo.com') ? hosts.filter((h) => h && h !== host).map((h) => url.replace(host, h)) : [];
}

/** Prüfabruf; ist der Server nicht erreichbar, über einen anderen. Liefert die Adresse, die geht. */
async function reachable(url: string, headers: Record<string, string>, signal?: AbortSignal): Promise<{ url: string; sizeBytes: number | null }> {
  try {
    return { url, sizeBytes: await assertStreamReadable(url, headers, signal) };
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    if (signal?.aborted || serverAnswered([reason])) throw e;
    for (const other of otherHosts(url)) {
      try {
        return { url: other, sizeBytes: await assertStreamReadable(other, headers, signal) };
      } catch {
        signal?.throwIfAborted();
      }
    }
    throw new Error(`${HOST_UNREACHABLE}: ${new URL(url).host} (${reason})`);
  }
}

async function resolveWithClient(
  videoId: string,
  client: Types.InnerTubeClient,
  quality: Exclude<StreamQuality, 'auto'>,
  signal?: AbortSignal,
): Promise<ResolvedStream> {
  const steps: string[] = [];
  let since = Date.now();
  const step = (name: string) => {
    steps.push(`${name} ${Date.now() - since} ms`);
    since = Date.now();
  };
  const yt = await getInnertube();
  step('Sitzung');
  signal?.throwIfAborted();
  // YTMUSIC braucht den PO-Token in der Player-Anfrage UND als &pot= an der URL (nur &pot= → 403 ab ~1 MB; geprüft 25.11.2026).
  let poToken: string | undefined;
  if (client === 'YTMUSIC') {
    try {
      poToken = await getPoToken(videoId);
    } catch (e) {
      throw new Error(`YouTube (${client}): kein PO-Token – ${e instanceof Error ? e.message : String(e)}`);
    }
    step(`PO-Token ${poToken.length} Zeichen`);
    signal?.throwIfAborted();
  }
  const info = poToken
    ? await yt.music.getInfo(videoId, { po_token: poToken })
    : await yt.getBasicInfo(videoId, { client });
  step('Songdaten');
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
  if (poToken) url += `&pot=${encodeURIComponent(poToken)}`;
  step('Entschlüsseln');
  let sizeBytes: number | null;
  try {
    ({ url, sizeBytes } = await reachable(url, { 'User-Agent': userAgentFor(client) }, signal));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (poToken && /HTTP 403/.test(msg)) {
      resetPoToken(); // der nächste Abruf holt einen neuen Minter
      notePoToken('403');
    }
    throw new Error(`${msg} (Video ${videoId}, itag ${chosen.format.itag}${poToken ? `, PO-Token ${poToken.length} Zeichen` : ''})`);
  }
  step('Prüfabruf');
  const durationSec = chosen.format.approx_duration_ms / 1000 || undefined;
  const songSec = info.basic_info.duration;
  if (durationSec && isTooShort(durationSec, songSec)) throw new Error(`nur ${Math.round(durationSec)} von ${songSec} s geliefert – Hörprobe, verworfen`);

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
    durationSec,
    checked: true,
    sizeBytes: sizeBytes ?? undefined,
    steps,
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
  noteClientSuccess(client);
  return stream;
}

/**
 * Hat eine frische Sitzung (Player-Code) mit neuem PO-Token nicht geholfen, frühestens nach 10 Minuten wieder –
 * sonst zahlt bei gesperrtem YouTube jeder Song die Wartezeit.
 */
const REFRESH_INTERVAL_MS = 10 * 60 * 1000;
let refreshFailedAt = 0;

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
        if (Date.now() - refreshFailedAt < REFRESH_INTERVAL_MS) {
          throw new Error('Eine frische Sitzung hat vor weniger als 10 Minuten nicht geholfen – übersprungen');
        }
        refreshFailedAt = Date.now();
        resetInnertube();
        resetPoToken();
        // Immer YTMUSIC: Nur dieser Weg nutzt den PO-Token.
        try {
          const stream = await resolveAndNote(videoId, 'YTMUSIC', quality, signal);
          refreshFailedAt = 0;
          return stream;
        } catch (e) {
          // Nur wenn YouTube ablehnt. Zeitüberschreitung beim Token oder ein nicht erreichbarer Server sagen nichts über die Sitzung.
          if (!serverAnswered([e instanceof Error ? e.message : String(e)])) refreshFailedAt = 0;
          throw e;
        }
      },
    },
  ];
}
