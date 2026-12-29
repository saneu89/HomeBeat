import { File } from 'expo-file-system';
import { getCachedPlay, touchCachedPlay } from '@/database/playCacheRepo';
import { getDownloadedFile } from '@/database/trackRepo';
import { getMatchProviders, getProvider, MATCH_ORDER } from '@/providers';
import type { UnifiedItem } from '@/types/UnifiedItem';

import { isAttemptDisabled } from '@/config/remote';

import { isCasting } from './castStore';
import { dlnaMedia } from './dlna/protocol';
import { isDlna } from './dlna/store';
import { findLocalFile, localFormat, type LocalTrack } from './localMusic';
import { losslessAttempts } from './lossless';
import { bestMatch } from './matching';
import { OFFLINE_MESSAGE, playbackSettings } from './playbackSettings';
import { noteWay } from './playbackStats';
import { remoteConfig } from './RemoteConfigService';
import { assertStreamReadable } from './streams/fetchUtils';
import { deadWays, HOST_UNREACHABLE, isTooShort, isTooSmall, serverAnswered } from './streams/health';
import { streamingQuality } from './streams/quality';
import type { ResolvedStream, StreamAttempt, StreamQuality } from './streams/types';

/**
 * StreamResolver (Abschnitt 2):
 * - Stream-URLs werden erst beim Abspielen geholt und nur kurz zwischengespeichert.
 * - Reihenfolge: Download → Musikdatei auf dem Handy (auch wenn sie denselben Song enthält) → Hör-Cache → eigene Quelle (bei YouTube: Direktabruf mit mehreren Clients)
 *   → gleicher Song bei anderen Quellen („Künstler – Titel“ mit Dauer-Abgleich ±5 s) in der
 *   Reihenfolge YouTube Music, JioSaavn, SoundCloud, Audius → zuletzt Invidious/Piped (langsam,
 *   meist offline – stünden sie vorne, käme die Ausweichquelle erst nach bis zu ~50 s).
 * - Qualität „Beste“: FLAC geht vor – eine FLAC-Datei auf dem Handy, dann derselbe Song bei Jamendo/Internet Archive (lossless.ts),
 *   beim angetippten Song aber nur, wenn die Antwort schon da ist.
 * - Jede URL wird vor der Übergabe an den Player ab 2 MB probegelesen (YouTube ohne PO-Token: 403).
 * - Fehlgeschlagene Wege werden über `exclude` übersprungen, damit der Player bei einem Fehler
 *   automatisch den nächsten Weg nimmt. Wege, die bei mehreren Songs nichts lieferten, bleiben eine Weile aus (health.ts).
 * - Deutlich zu kurze Streams (Hörproben) werden verworfen.
 */

export interface ResolveOptions {
  /** Ohne Angabe: Streaming-Qualität aus den Einstellungen. */
  quality?: Exclude<StreamQuality, 'auto'>;
  /** Schlüssel bereits fehlgeschlagener Wege. */
  exclude?: ReadonlySet<string>;
  signal?: AbortSignal;
  /** Nur lokale Dateien (gilt im Offline-Modus immer). */
  offlineOnly?: boolean;
  /** FLAC-Suche bei „Beste“: nur schon Bekanntes (Standard), auf die Antwort warten oder gar nicht. */
  lossless?: 'known' | 'wait' | 'none';
  /** Nichts von YouTube holen (Hör-Cache: jeder Abruf zusätzlich erhöht das Risiko einer Sperre). */
  withoutYouTube?: boolean;
}

export interface ResolveResult {
  stream: ResolvedStream;
  /** Schlüssel des erfolgreichen Wegs – bei späterem Wiedergabefehler in `exclude` aufnehmen. */
  attemptKey: string;
  /** Der Eintrag, dessen Stream tatsächlich gespielt wird (bei Songs ohne eigenen Stream: der Treffer). */
  playedItem: UnifiedItem;
  /** Fehlermeldungen übersprungener Wege (für die Diagnose). */
  failures: string[];
  /** Wie lange welcher Schritt gedauert hat (für die Diagnose). */
  timing?: string[];
}

export class StreamUnavailableError extends Error {
  readonly failures: string[];

  constructor(failures: string[]) {
    super('Für diesen Song wurde gerade keine abspielbare Quelle gefunden.');
    this.failures = failures;
    this.name = 'StreamUnavailableError';
  }
}

/** „Nur kurz“: höchstens 10 Minuten, nie über die Gültigkeit der URL hinaus. */
const CACHE_TTL_MS = 10 * 60 * 1000;
const ATTEMPT_TIMEOUT_MS = 12_000;
/** YouTube direkt besteht aus mehreren Schritten mit je eigenem Zeitlimit (Token bis 10,5 s, Abrufe bis 10 s). */
const YOUTUBE_TIMEOUT_MS = 25_000;
/** Danach wird kein weiterer Weg mehr angefangen, damit ein Song nie über eine Minute lädt. */
const TOTAL_MS = 35_000;
const MATCH_SEARCH_TIMEOUT_MS = 8_000;

type Candidate = { key: string; item: UnifiedItem; attempt: StreamAttempt };

function fileCandidate(own: LocalTrack): Candidate {
  const key = 'local:datei';
  const resolve = async () => ({ url: own.uri, source: own.source, via: 'Auf diesem Handy', isLocal: true, ...localFormat(own), expiresAt: Number.MAX_SAFE_INTEGER });
  return { key, item: own, attempt: { key, resolve } };
}

function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>, timeoutMs: number, outer?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  outer?.addEventListener('abort', onAbort);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('Zeitüberschreitung'));
    }, timeoutMs);
  });
  return Promise.race([run(controller.signal), timeout]).finally(() => {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onAbort);
  });
}

class StreamResolverImpl {
  private cache = new Map<string, { result: ResolveResult; until: number }>();
  /** Treffer für Songs ohne eigenen Stream: "<itemId>|<providerId>" → Treffer oder null (nichts gefunden). */
  private matches = new Map<string, UnifiedItem | null>();

  /** Verwirft den zwischengespeicherten Stream (z. B. nach einem Wiedergabefehler). */
  invalidate(itemId: string): void {
    for (const key of this.cache.keys()) if (key.startsWith(`${itemId}|`)) this.cache.delete(key);
  }

  async resolve(item: UnifiedItem, options: ResolveOptions = {}): Promise<ResolveResult> {
    const quality = options.quality ?? (await streamingQuality());
    const exclude = options.exclude ?? new Set<string>();
    const dlna = isDlna();
    const cacheKey = `${item.id}|${quality}${dlna ? '|dlna' : ''}`;
    const cached = this.cache.get(cacheKey);
    const offline = playbackSettings.get().offlineMode;
    if (cached && !offline && cached.until > Date.now() && !exclude.has(cached.result.attemptKey) && !(options.withoutYouTube && cached.result.playedItem.source === 'yt')) {
      return { ...cached.result, failures: [], timing: ['Adresse war schon da'] }; // Fehlschläge stehen schon im Protokoll des ersten Abrufs
    }

    const failures: string[] = [];
    /** Gescheiterte Wege mit ihrer Dauer. */
    const tried: [key: string, ms: number][] = [];
    /** Die davon, die etwas über den Weg aussagen. */
    const refused: string[] = [];
    const begun = Date.now();
    for await (const candidate of this.candidates(item, quality, exclude, failures, options)) {
      if (isAttemptDisabled(remoteConfig(), candidate.key)) {
        failures.push(`${candidate.key}: per Fern-Konfiguration abgeschaltet`);
        continue;
      }
      if (deadWays.isDead(candidate.key)) {
        failures.push(`${candidate.key}: zuletzt mehrfach gescheitert – ausgelassen`);
        continue;
      }
      if (Date.now() - begun > TOTAL_MS) {
        failures.push('Weitere Wege nicht versucht: hat schon zu lange gedauert');
        break;
      }
      const started = Date.now();
      const configured = remoteConfig().timeoutsMs?.streamAttempt ?? ATTEMPT_TIMEOUT_MS;
      const limit = candidate.key.includes('yt-direct:') ? Math.max(configured, YOUTUBE_TIMEOUT_MS) : configured;
      try {
        const stream = await withTimeout(async (signal) => {
          const s = await candidate.attempt.resolve(signal);
          if (dlna && !dlnaMedia(s)) throw new Error('Format kann das verbundene Gerät nicht abspielen');
          // HLS-Wiedergabelisten sind klein, Live-Streams endlos – dort nichts zu prüfen.
          if (s.isLocal || item.isLive || /mpegurl/i.test(s.mimeType ?? '')) return s;
          const bytes = s.checked ? s.sizeBytes : await assertStreamReadable(s.url, s.headers, signal);
          const durationSec = candidate.item.durationSec ?? item.durationSec;
          if (item.type === 'track') {
            if (s.durationSec && isTooShort(s.durationSec, durationSec)) throw new Error(`nur ${Math.round(s.durationSec)} von ${durationSec} s lang – Hörprobe, verworfen`);
            if (bytes && isTooSmall(bytes, durationSec, s.bitrateKbps)) throw new Error(`nur ${Math.round(bytes / 1024)} KB für ${durationSec} s – Hörprobe, verworfen`);
          }
          // Nennt die Quelle keine Bitrate: aus Größe und Dauer berechnen.
          return bytes && durationSec && !s.bitrateKbps ? { ...s, bitrateKbps: Math.round((bytes * 8) / durationSec / 1000) } : s;
        }, limit, options.signal);
        const result: ResolveResult = { stream, attemptKey: candidate.key, playedItem: candidate.item, failures };
        result.timing = [...tried.map(([key, ms]) => `${key} gescheitert nach ${ms} ms`), `${candidate.key} ${Date.now() - started} ms`, ...(stream.steps ?? [])];
        deadWays.noteSuccess(candidate.key);
        if (!candidate.key.startsWith('local')) noteWay(candidate.key, true);
        refused.forEach((key) => deadWays.noteFailure(key, item.id));
        // Beim Streamen auf ein anderes Gerät nicht merken, sonst ginge danach der Stream vor die Datei auf dem Handy.
        if (!stream.isLocal && !isCasting()) {
          this.cache.set(cacheKey, { result, until: Math.min(stream.expiresAt, Date.now() + CACHE_TTL_MS) });
        }
        return result;
      } catch (e) {
        options.signal?.throwIfAborted();
        const reason = e instanceof Error ? e.message : String(e);
        const ms = Date.now() - started;
        // Das Zeitlimit kann nur so spät greifen, wenn Android die App zwischendurch angehalten hat.
        const late = ms > limit + 5000 ? ` (erst nach ${Math.round(ms / 1000)} s, App war angehalten)` : '';
        failures.push(`${candidate.key}: ${reason}${late}`);
        if (!candidate.key.startsWith('local')) noteWay(candidate.key, false, reason + late, item.id);
        tried.push([candidate.key, ms]);
        if (!reason.startsWith(HOST_UNREACHABLE)) refused.push(candidate.key);
      }
    }
    if (serverAnswered(failures)) refused.forEach((key) => deadWays.noteFailure(key, item.id));
    throw new StreamUnavailableError(failures);
  }

  private async *candidates(
    item: UnifiedItem,
    quality: Exclude<StreamQuality, 'auto'>,
    exclude: ReadonlySet<string>,
    failures: string[],
    options: ResolveOptions,
  ): AsyncGenerator<Candidate> {
    // 1. Lokale Datei (funktioniert auch im Flugmodus) – außer auf Lautsprecher und TV, die nicht auf das Handy zugreifen können
    const casting = isCasting();
    const ownFile = casting || exclude.has('local:datei') ? undefined : await findLocalFile(item);
    const flacFirst = quality === 'best' && !!ownFile && localFormat(ownFile).codec === 'flac';
    if (ownFile && flacFirst) yield fileCandidate(ownFile);
    const file = item.localFileUri || casting ? null : await getDownloadedFile(item.id);
    const localUri = casting ? undefined : (item.localFileUri ?? file?.fileUri);
    if (localUri && !exclude.has('local')) {
      yield {
        key: 'local',
        item,
        attempt: {
          key: 'local',
          resolve: async () => {
            // Zum Beispiel auf einer SD-Karte, die gerade nicht eingelegt ist → aus dem Netz spielen.
            if (file && !new File(file.fileUri).exists) throw new Error('Datei fehlt');
            return {
              url: localUri,
              source: item.source,
              via: 'Datei',
              isLocal: true,
              bitrateKbps: file?.bitrateKbps ?? item.bitrateKbps,
              codec: file?.codec ?? item.codec,
              loudnessDb: file?.loudnessDb ?? undefined,
              expiresAt: Number.MAX_SAFE_INTEGER,
            };
          },
        },
      };
    }
    if (ownFile && !flacFirst) yield fileCandidate(ownFile);
    const heard = casting || exclude.has('local:cache') ? null : await getCachedPlay(item.id);
    if (heard) {
      yield {
        key: 'local:cache',
        item,
        attempt: {
          key: 'local:cache',
          resolve: async () => {
            await touchCachedPlay(item.id);
            return {
              url: heard.file_uri,
              source: heard.source,
              via: 'Zwischenspeicher',
              isLocal: true,
              bitrateKbps: heard.bitrate_kbps ?? undefined,
              codec: heard.codec ?? undefined,
              loudnessDb: heard.loudness_db ?? undefined,
              expiresAt: Number.MAX_SAFE_INTEGER,
            };
          },
        },
      };
    }
    if (playbackSettings.get().offlineMode) failures.push(OFFLINE_MESSAGE);
    if (options.offlineOnly || playbackSettings.get().offlineMode) return;

    // Derselbe Song verlustfrei
    if (quality === 'best' && options.lossless !== 'none') for (const c of await losslessAttempts(item, options.lossless === 'wait')) if (!exclude.has(c.key)) yield c;

    // 2. Eigene Quelle des Eintrags
    const own = options.withoutYouTube && item.source === 'yt' ? undefined : getProvider(item.source);
    for (const attempt of own?.streamAttempts?.(item, quality) ?? []) {
      if (!exclude.has(attempt.key)) yield { key: attempt.key, item, attempt };
    }

    // 3. Gleicher Song bei anderen Quellen
    if (item.type === 'track') {
      const matchProviders = getMatchProviders();
      for (const id of MATCH_ORDER) {
        if (id === item.source || (options.withoutYouTube && id === 'yt')) continue;
        const provider = matchProviders.find((p) => p.id === id);
        if (!provider) {
          failures.push(`match:${id}: ausgeschaltet oder ohne Schlüssel – nicht versucht`);
          continue;
        }
        const match = await this.findMatch(item, provider.id, options.signal, failures);
        if (!match) continue;
        for (const attempt of provider.streamAttempts?.(match, quality) ?? []) {
          const key = `match:${provider.id}:${attempt.key}`;
          if (!exclude.has(key)) yield { key, item: match, attempt };
        }
      }
    }

    // 4. Langsame Notwege der eigenen Quelle (Invidious/Piped) zuletzt
    for (const attempt of own?.fallbackStreamAttempts?.(item, quality) ?? []) {
      if (!exclude.has(attempt.key)) yield { key: attempt.key, item, attempt };
    }
  }

  private async findMatch(
    item: UnifiedItem,
    providerId: UnifiedItem['source'],
    signal: AbortSignal | undefined,
    failures: string[],
  ): Promise<UnifiedItem | null> {
    const key = `${item.id}|${providerId}`;
    if (this.matches.has(key)) return this.matches.get(key) ?? null;
    const provider = getProvider(providerId);
    if (!provider) return null;
    try {
      const results = await withTimeout(
        (s) => provider.search(`${item.artist} ${item.title}`.trim(), { types: ['track'], signal: s, limit: 15 }),
        MATCH_SEARCH_TIMEOUT_MS,
        signal,
      );
      const match = bestMatch(item, results) ?? null;
      this.matches.set(key, match);
      if (!match) failures.push(`suche:${providerId}: ${results.length} Ergebnisse, kein passender Treffer (Künstler/Titel/Dauer ±5 s)`);
      return match;
    } catch (e) {
      signal?.throwIfAborted();
      failures.push(`suche:${providerId}: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  }
}

export const StreamResolver = new StreamResolverImpl();
