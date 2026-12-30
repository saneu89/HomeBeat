import TrackPlayer, {
  DEFAULT_CAST_RECEIVER_APP_ID,
  Event,
  PlaybackState,
  PlayerCommand,
  type MediaItem,
} from '@rntp/player';

import { getNetworkStateAsync, NetworkStateType } from 'expo-network';
import { AppState, Platform } from 'react-native';

import { getCachedPlay, listCachedPlays } from '@/database/playCacheRepo';
import { deletePosition, getPosition, savePosition } from '@/database/recentRepo';
import { recordPlay as savePlay, recordSkip as saveSkip } from '@/database/trackRepo';
import Devices from '../../modules/devices/index';
import LocalMusic from '../../modules/local-music/index';
import { SOURCE_BADGE, type UnifiedItem } from '@/types/UnifiedItem';
import { withoutToken } from '@/utils/redact';
import { formatDuration } from '@/utils/format';
import { shuffled } from '@/utils/shuffle';

import { keepAwake } from './background';
import { castStore, isCasting } from './castStore';
import { DlnaService } from './dlna/DlnaService';
import { dlnaStore, isDlna } from './dlna/store';
import { applyEqualizer } from './equalizer';
import { currentEntry, playerStore, type QueueEntry, type SleepTimerChoice } from './playerStore';
import { StreamResolver, StreamUnavailableError, type ResolveOptions, type ResolveResult } from './StreamResolver';
import { fetchWithTimeout } from './streams/fetchUtils';
import { playerHeaders } from './streams/playerHeaders';
import { deadWays, isTooShort, trueDuration } from './streams/health';
import { DownloadService } from './DownloadService';
import { logPlaybackError, logStart, type PlaybackErrorEntry } from './errorLog';
import { noteSongStart, noteStall, type NetKind, type StartKind } from './playbackStats';
import { reportPlaybackFailure } from './observe';
import { findLocalFile } from './localMusic';
import { PlayCache } from './PlayCache';
import { playbackSettings, volumeFor } from './playbackSettings';
import { privateSession } from './privacy';
import { similarSongs } from './similarSongs';
import { notePlayerSetup, type StartReason } from './startLog';
import { toast } from './toastStore';

/**
 * AudioPlayerService (Abschnitt 5) auf Basis von @rntp/player (react-native-track-player v5):
 * Hintergrundwiedergabe, Sperrbildschirm, Benachrichtigung, Bluetooth-Tasten.
 *
 * Die Warteschlange gehört der App (playerStore). Dem nativen Player werden immer nur der
 * aktuelle und der nächste Titel übergeben – jeweils mit frisch aufgelöster Stream-URL, weil
 * Stream-URLs ablaufen. Fällt ein Stream während der Wiedergabe aus, holt die App erst denselben Weg
 * neu (frische Adresse), danach den nächsten Weg/die nächste Quelle, und spielt an derselben Stelle weiter.
 * Klappt keine Quelle, stoppt die Wiedergabe bei diesem Song (kein automatischer Sprung zum
 * nächsten Titel): Fehler mit Protokoll anzeigen, „Erneut versuchen“ / „Nächster Song“ anbieten.
 */

const MAX_RECOVERIES_PER_ENTRY = 8;
/** Fällt derselbe Weg nach einer Erneuerung so bald wieder aus, kommt der nächste dran. */
const RENEW_AGAIN_AFTER_SEC = 30;
/** So lange bleibt die Benachrichtigung bei Pause stehen. */
const CLOSE_AFTER_PAUSE_SEC = 30 * 60;
/** Unter dieser Spielzeit zählt „Weiter“ als Überspringen (für Empfehlungen). */
const SKIP_THRESHOLD_SEC = 30;
/** So oft wird die Stelle in Hörbüchern und Podcasts gemerkt. */
const SAVE_POSITION_MS = 10_000;
/** Unter 15 s gilt eine Folge als nicht angefangen, 30 s vor Schluss als zu Ende gehört. */
const STARTED_AFTER_SEC = 15;
const FINISHED_BEFORE_END_SEC = 30;
const SPEECH_TYPES: ReadonlySet<UnifiedItem['type']> = new Set(['audiobook', 'podcast_episode']);

/**
 * Im Auto angetippte Einträge (AutoService): Android Auto verlangt sofort eine Adresse, deshalb spielt der Player kurz
 * eine stille Datei, bis der richtige Song aufgelöst ist. Ihre Ereignisse gehören nicht zur Warteschlange.
 */
export const CAR_PREFIX = 'car:';
export const CAR_PLACEHOLDER = 'asset://homebeat_silence.wav';
const isPlaceholder = () => !!TrackPlayer.getActiveMediaItem()?.mediaId?.startsWith(CAR_PREFIX);

let uidCounter = 0;
const newUid = () => `q${Date.now().toString(36)}${(uidCounter++).toString(36)}`;

interface AttemptState {
  /** Fehlgeschlagene Wege. */
  exclude: Set<string>;
  /** Der zuletzt genutzte Weg. */
  lastKey?: string;
  recoveries: number;
  log: string[];
  /** Je Weg die Stelle im Song, an der er zuletzt erneuert wurde. */
  renewed: Map<string, number>;
  /** Stelle des letzten Abbruchs, für „Erneut versuchen“. */
  position?: number;
}

/** Pro Warteschlangen-Eintrag. */
const attempts = new Map<string, AttemptState>();
/** Aufgelöste Streams für den nativen Player, je uid. */
const resolved = new Map<string, ResolveResult>();
/** Läuft gerade eine Ladeoperation? Neuere Operationen machen ältere ungültig. */
let loadToken = 0;
/** Zählt jede neu gestartete Liste; wer im Hintergrund nachlädt, erkennt so, dass er überholt ist. */
let session = 0;
let setupDone = false;
let listening = false;
let subscribed = false;
/** Player geleert, damit die Benachrichtigung verschwindet; „Play“ lädt den Song an dieser Stelle neu. */
let closed: { uid: string; position: number } | undefined;
/** Der Sleep-Timer des Players misst gerade die Pause (er zählt auch, wenn Android die Timer der App anhält). */
let pauseTimer = false;
/** Song, dessen Ladezeit bis zum ersten Ton gemessen wird. */
let starting: { uid: string; at: number; handed?: number } | undefined;
/** Laufender Song im Protokoll der Ladezeiten; dort steht auch jedes Nachladen mittendrin. */
let measured: { uid: string; entry: PlaybackErrorEntry; stalls: number } | undefined;
/** Der Player lädt gerade mitten im Song nach. */
let stall: { uid: string; at: number; position: number } | undefined;
let lastSeek = 0;
/** iPhone: Fortschritt beim Songende, um ein Hängenbleiben an der echten Länge zu erkennen. */
let endWatch: { uid: string; position: number; still: number; done?: boolean } | undefined;
const IOS = Platform.OS === 'ios';

/** Private Sitzung: nichts in den Verlauf. */
const recordPlay = ({ item, context }: QueueEntry) => (privateSession.get() ? Promise.resolve() : savePlay(item, context));
const recordSkip = (item: UnifiedItem) => (privateSession.get() ? Promise.resolve() : saveSkip(item));

/** Ohne Audio-Fokus pausiert Android bei Anrufen nicht mehr – das übernimmt die Anruf-Erkennung des Moduls local-music. */
let pausedForCall = false;
/** Anruf-Erkennung nur, solange der Player ohne Audio-Fokus läuft; je Einrichten neu, damit sie zur aktuellen Einstellung passt. */
let callSubscription: { remove: () => void } | undefined;
function onCallChange({ inCall }: { inCall: boolean }) {
  if (inCall && TrackPlayer.isPlaying()) {
    pausedForCall = true;
    TrackPlayer.pause();
  } else if (!inCall && pausedForCall) {
    pausedForCall = false;
    TrackPlayer.play();
  }
}

function attemptState(uid: string) {
  let a = attempts.get(uid);
  if (!a) {
    a = { exclude: new Set(), recoveries: 0, log: [], renewed: new Map() };
    attempts.set(uid, a);
  }
  return a;
}

function toMediaItem(entry: QueueEntry, result: ResolveResult): MediaItem {
  const { item } = entry;
  const headers = playerHeaders(result.stream);
  return {
    mediaId: entry.uid,
    url: headers ? { uri: result.stream.url, headers } : result.stream.url,
    title: item.title,
    artist: item.artist,
    albumTitle: item.album,
    // Im Offline-Modus soll auch die Benachrichtigung kein Cover aus dem Netz holen.
    artworkUrl: DownloadService.artworkFor(item.id) ?? (playbackSettings.get().offlineMode && item.artworkUrl?.startsWith('http') ? undefined : item.artworkUrl),
    duration: item.durationSec,
    isLive: item.isLive,
    mimeType: result.stream.mimeType,
    extras: { itemId: item.id },
  };
}

async function resolveEntry(entry: QueueEntry, token: number, lossless: ResolveOptions['lossless']): Promise<ResolveResult | null> {
  const a = attemptState(entry.uid);
  let result: ResolveResult;
  try {
    result = await StreamResolver.resolve(entry.item, { exclude: a.exclude, lossless });
  } catch (e) {
    a.log.push(...(e instanceof StreamUnavailableError ? e.failures : [errorText(e)]));
    throw e;
  }
  a.log.push(...result.failures);
  const s = result.stream;
  a.log.push(`${result.attemptKey}: URL erhalten (${[s.via, s.mimeType, s.bitrateKbps && `${s.bitrateKbps} kbps`].filter(Boolean).join(', ')})${result.playedItem.id !== entry.item.id ? ` – Treffer: „${result.playedItem.title}“ – ${result.playedItem.artist}` : ''}`);
  if (token !== loadToken) return null;
  a.lastKey = result.attemptKey;
  resolved.set(entry.uid, result);
  return result;
}

const startKind = (key: string | undefined): StartKind => (key === 'local:cache' ? 'cache' : key === 'local' || key === 'local:datei' ? 'handy' : 'stream');
async function netKind(): Promise<NetKind> {
  const type = (await getNetworkStateAsync().catch(() => null))?.type;
  return type === NetworkStateType.WIFI || type === NetworkStateType.ETHERNET ? 'wlan' : type === NetworkStateType.CELLULAR ? 'mobil' : 'sonst';
}
/** Tageszusammenfassung: ein Song spielt (angetippt mit Ladezeit, vorgeladen ohne). */
const countStart = (uid: string, ms?: number) => {
  const kind = startKind(resolved.get(uid)?.attemptKey);
  void netKind().then((net) => noteSongStart(kind, net, ms));
};

/** Erster Ton nach dem Antippen: Ladezeit für die Diagnose festhalten. */
function noteStart() {
  const entry = currentEntry();
  if (!entry || isPlaceholder() || starting?.uid !== entry.uid || playerStore.get().loading) return;
  countStart(entry.uid, Date.now() - starting.at);
  const details = [...(resolved.get(entry.uid)?.timing ?? []), `Player bis zum ersten Ton ${Date.now() - (starting.handed ?? starting.at)} ms`];
  measured = { uid: entry.uid, entry: logStart({ song: songName(entry), message: `${((Date.now() - starting.at) / 1000).toFixed(1)} s bis zum ersten Ton`, details }), stalls: 0 };
  starting = undefined;
}

const MAX_STALLS = 20;
/** So lange nach einem Sprung ist Nachladen normal. */
const SEEK_MS = 3000;

/** Ladekreis mitten im Song für die Diagnose festhalten: Stelle, Dauer und wie viel danach vorgeladen war. */
function noteBuffering(state: PlaybackState) {
  const entry = currentEntry();
  if (!entry || isPlaceholder() || measured?.uid !== entry.uid) return;
  const { position, buffered } = TrackPlayer.getProgress();
  if (state === PlaybackState.Buffering && !playerStore.get().loading && Date.now() - lastSeek > SEEK_MS) stall ??= { uid: entry.uid, at: Date.now(), position };
  if (state !== PlaybackState.Ready || !stall) return;
  if (stall.uid === entry.uid) noteStall();
  if (stall.uid === entry.uid && ++measured.stalls <= MAX_STALLS) {
    measured.entry.details.push(`Nachgeladen bei ${formatDuration(stall.position)}: ${((Date.now() - stall.at) / 1000).toFixed(1)} s (danach ${Math.max(0, Math.round(buffered - position))} s Vorrat)`);
  }
  stall = undefined;
}

/** „Lautstärke angleichen“ für den laufenden Song. */
function applyVolume() {
  const entry = currentEntry();
  const loudnessDb = entry ? resolved.get(entry.uid)?.stream.loudnessDb : undefined;
  // Läuft der Ton auf einem DLNA-Gerät, spielt das Handy stumm mit.
  TrackPlayer.setVolume(isDlna() ? 0 : volumeFor(loudnessDb, playbackSettings.get().loudness));
}

/** Im Offline-Modus abspielbar: Download, Datei auf dem Handy oder Hör-Cache (`cached`: dessen Song-IDs). */
const onDevice = async (item: UnifiedItem, cached: ReadonlySet<string>) =>
  !!item.localFileUri ||
  DownloadService.infoFor(item.id)?.status === 'done' ||
  (cached.has(item.id) && !!(await getCachedPlay(item.id))) ||
  !!(await findLocalFile(item));

/** Song lief regulär zu Ende: gestreamte kommen in den Hör-Cache, außer von YouTube (siehe PlayCache). */
function onFinished(entry: QueueEntry) {
  const stream = resolved.get(entry.uid)?.stream;
  if (stream && !stream.isLocal && stream.source !== 'yt') void keepAwake(PlayCache.keep(entry.item));
  if (SPEECH_TYPES.has(entry.item.type)) deletePosition(entry.item.id).catch(() => undefined);
}

const knownDuration = (entry: QueueEntry | null | undefined) => (entry ? (entry.item.durationSec ?? resolved.get(entry.uid)?.stream.durationSec) : undefined);

/** Stelle und Länge des laufenden Titels; die Länge beim iPhone berichtigt (`trueDuration`). */
function progress() {
  const { position, duration } = TrackPlayer.getProgress();
  return { position, duration: trueDuration(duration, knownDuration(currentEntry()), IOS) };
}

/**
 * iPhone mit berichtigter Länge: Der Player glaubt an die doppelte Dauer und meldet das Ende evtl. nicht.
 * Bleibt die Stelle an der echten Länge stehen (oder läuft darüber), genau einmal wie am regulären Ende weiter.
 */
function onProgressTick(e: { mediaId: string; position: number; duration: number }) {
  const entry = currentEntry();
  if (!entry || entry.uid !== e.mediaId || closed || isPlaceholder() || playerStore.get().loading || playerStore.get().error) return;
  const known = knownDuration(entry);
  if (!known || e.duration === known || trueDuration(e.duration, known, IOS) !== known) return;
  const prev = endWatch?.uid === entry.uid ? endWatch : undefined;
  if (prev?.done) return;
  const still = prev && Math.abs(e.position - prev.position) < 0.2 ? prev.still + 1 : 0;
  endWatch = { uid: entry.uid, position: e.position, still };
  const paused = TrackPlayer.getPlaybackState() === PlaybackState.Ready && !TrackPlayer.isPlaying();
  if (e.position < known - 1.5 || paused || (still < 2 && e.position < known + 2)) return;
  endWatch.done = true;
  if (playerStore.get().sleepTimer === 'endOfTrack') {
    TrackPlayer.cancelSleepTimer();
    TrackPlayer.pause();
    playerStore.set({ sleepTimer: 'off' });
    startPauseTimer();
    return;
  }
  const queue = TrackPlayer.getQueue();
  const active = TrackPlayer.getActiveMediaItemIndex() ?? 0;
  if (queue.length > active + 1) {
    onFinished(entry); // der Übergang kommt dann nicht als „auto“
    TrackPlayer.skipToNext();
  } else onEnded();
}

/** Aus „Weiterhören“ entfernt, aber noch geladen (uid): erst nach erneutem Abspielen wieder merken. */
let forgotten: string | undefined;

/** Stelle im laufenden Hörbuch oder Podcast merken („Weiterhören“). */
function rememberPosition() {
  const s = playerStore.get();
  const entry = currentEntry(s);
  if (!entry || !SPEECH_TYPES.has(entry.item.type) || entry.item.isLive || s.loading || s.error || privateSession.get() || isPlaceholder()) return;
  if (forgotten === entry.uid) {
    if (!TrackPlayer.isPlaying()) return;
    forgotten = undefined;
  }
  const { position, duration } = progress();
  if (position < STARTED_AFTER_SEC || duration <= 0) return;
  const done = position > duration - FINISHED_BEFORE_END_SEC;
  (done ? deletePosition(entry.item.id) : savePosition(entry.item.id, position, duration, entry.context)).catch(() => undefined);
}

function publishNowPlaying(entry: QueueEntry, result: ResolveResult) {
  playerStore.set({
    nowPlaying: {
      uid: entry.uid,
      badge: result.attemptKey === 'local' ? 'OFFLINE' : SOURCE_BADGE[result.stream.source],
      via: result.stream.via,
      bitrateKbps: result.stream.bitrateKbps,
      codec: result.stream.codec,
      isLocal: result.stream.isLocal,
      // Ausweichquelle: tatsächlich gefundenen Eintrag zeigen, damit falsche Treffer auffallen.
      matched: result.playedItem.id !== entry.item.id ? { title: result.playedItem.title, artist: result.playedItem.artist } : undefined,
    },
  });
}

interface LoadOptions {
  autoplay: boolean;
  startAt?: number;
  recovery?: boolean;
}

const songName = ({ item }: QueueEntry) => [item.artist, item.title].filter(Boolean).join(' – ');

/** Lädt den aktuellen Eintrag neu in den nativen Player (optional ab einer Position). */
const loadCurrent = (options: LoadOptions) => keepAwake(load(options));

async function load(options: LoadOptions): Promise<void> {
  const token = ++loadToken;
  const s = playerStore.get();
  const entry = currentEntry(s);
  if (!entry) return;
  AudioPlayerService.setup('Wiedergabe'); // nach releaseWhenHidden oder beim ersten Abspielen
  playerStore.set({ loading: true, error: null, errorDetails: [] });
  closed = undefined;
  stall = undefined;
  stopPauseTimer();
  if (!options.recovery) {
    attemptState(entry.uid).position = undefined;
    starting = options.autoplay ? { uid: entry.uid, at: Date.now() } : undefined;
  }
  // Mitten im Song nicht zu einer anderen Fassung wechseln, es sei denn, sie lief schon.
  const keepVersion = options.recovery && !attemptState(entry.uid).lastKey?.startsWith('flac:');

  // Abspielgeschwindigkeit nur bei Hörbüchern und Podcasts
  const speech = SPEECH_TYPES.has(entry.item.type);
  TrackPlayer.setPlaybackSpeed(speech && !isDlna() ? s.playbackSpeed : 1);

  try {
    const result = await resolveEntry(entry, token, keepVersion ? 'none' : 'known');
    if (!result) return;
    // Hörbücher und Podcasts gehen dort weiter, wo zuletzt aufgehört wurde.
    const startAt = options.startAt ?? (speech ? await getPosition(entry.item.id).catch(() => undefined) : undefined);
    if (token !== loadToken) return;
    applyVolume();
    TrackPlayer.setMediaItems([toMediaItem(entry, result)]);
    if (starting) starting.handed = Date.now();
    if (startAt && startAt > 1) TrackPlayer.seekTo(startAt);
    if (options.autoplay) TrackPlayer.play();
    if (isDlna()) void DlnaService.load(entry.item, result.stream, options.autoplay, startAt);
    publishNowPlaying(entry, result);
    playerStore.set({ loading: false });
    // Bei einer Wiederherstellung nach einem Fehler nicht erneut als „gespielt“ zählen
    if (!options.recovery) recordPlay(entry).catch(() => undefined);
    applySleepTimerAfterLoad();
    void prepareNext(token);
  } catch (e) {
    if (token !== loadToken) return;
    const online = (await getNetworkStateAsync().catch(() => null))?.isConnected !== false;
    if (token !== loadToken) return;
    // Ohne Internet oder im Offline-Modus ist nichts kaputt: nicht als Fehler melden.
    const fault = online && !playbackSettings.get().offlineMode;
    failStop(
      entry,
      !(e instanceof StreamUnavailableError)
        ? errorText(e)
        : playbackSettings.get().offlineMode
          ? `„${entry.item.title}“ ist nicht auf dem Handy gespeichert, und der Offline-Modus ist an.`
          : online
            ? `„${entry.item.title}“ konnte über keine Quelle geladen werden.`
            : 'Keine Internetverbindung. Gerade spielen nur Songs, die auf dem Handy gespeichert sind.',
      fault,
    );
  }
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Kein Weg hat funktioniert: Wiedergabe bei diesem Song anhalten – nie automatisch weiterspringen.
 * Der Fehler erscheint im Player und (über die Titel-Metadaten) in der Benachrichtigung/auf dem Sperrbildschirm.
 */
function failStop(entry: QueueEntry, reason: string, report = true) {
  const message = withoutToken(reason);
  const details = attemptState(entry.uid).log.map(withoutToken);
  playerStore.set({ loading: false, error: message, errorDetails: details });
  logPlaybackError({ song: songName(entry), message, details });
  if (report) void reportPlaybackFailure(entry.item.source, message, details).catch(() => undefined);
  toast.show(message);
  TrackPlayer.pause();
  DlnaService.setPlaying(false);
  DownloadService.setPlaying(false);
  startPauseTimer();
  const active = TrackPlayer.getActiveMediaItemIndex();
  if (active != null && TrackPlayer.getQueue().length > active) {
    // Vorab geladenen nächsten Titel entfernen, damit nichts von selbst weiterläuft.
    if (TrackPlayer.getQueue().length > active + 1) TrackPlayer.removeMediaItems(active + 1, TrackPlayer.getQueue().length);
    TrackPlayer.updateMetadata(active, {
      title: entry.item.title,
      artist: 'Nicht abspielbar – in HomeBeat öffnen',
      artworkUrl: entry.item.artworkUrl,
    });
  }
}

/** Prüfabruf nach einem Player-Fehler: HTTP-Status am Anfang, bei 1 MB und bei 2,5 MB (YouTube sperrt ab ~1 MB). */
async function probeStream(result: ResolveResult): Promise<string> {
  if (result.stream.isLocal) return 'lokale Datei';
  const ranges = ['0-65535', '1048576-1114111', '2500000-2565535'];
  const parts = await Promise.all(
    ranges.map(async (range) => {
      try {
        const res = await fetchWithTimeout(result.stream.url, {
          headers: { ...result.stream.headers, Range: `bytes=${range}` },
          timeoutMs: 6000,
        });
        res.body?.cancel().catch(() => undefined);
        return `Bytes ${range}: HTTP ${res.status}`;
      } catch (e) {
        return `Bytes ${range}: ${errorText(e)}`;
      }
    }),
  );
  return parts.join(', ');
}

/** Löst den nächsten Titel vorab auf und hängt ihn an den nativen Player an (lückenloser Übergang). */
const prepareNext = (token: number) => keepAwake(prepare(token));

async function prepare(token: number): Promise<void> {
  if (closed) return;
  const s = playerStore.get();
  const next = s.index + 1 < s.queue.length ? s.queue[s.index + 1] : null;
  if (!next) {
    // Aus der Warteschlange entfernt, aber schon vorgeladen → darf nicht mehr von selbst kommen.
    const active = TrackPlayer.getActiveMediaItemIndex() ?? 0;
    const loaded = TrackPlayer.getQueue().length;
    if (loaded > active + 1) TrackPlayer.removeMediaItems(active + 1, loaded);
    return extendQueue();
  }
  try {
    const result = await resolveEntry(next, token, 'wait');
    if (!result || token !== loadToken) return;
    const queue = TrackPlayer.getQueue();
    const activeIdx = TrackPlayer.getActiveMediaItemIndex() ?? 0;
    // Alles nach dem aktiven Titel ersetzen
    if (queue.length > activeIdx + 1) TrackPlayer.removeMediaItems(activeIdx + 1, queue.length);
    TrackPlayer.addMediaItem(toMediaItem(next, result));
  } catch {
    // Kein Vorab-Stream: Beim Titelende wird der Eintrag regulär geladen (inkl. Ausweichquellen).
  }
}

/** Eintrag, zu dem gerade ähnliche Songs gesucht werden. */
let extending: string | undefined;

/** Autoplay: Läuft der letzte Song der Warteschlange, ähnliche anhängen. Nach einem Fehler nie. */
async function extendQueue(): Promise<void> {
  const s = playerStore.get();
  const last = currentEntry(s);
  const { autoplay, offlineMode } = playbackSettings.get();
  if (!last || s.index !== s.queue.length - 1 || s.error || !autoplay || offlineMode) return;
  if (last.item.type !== 'track' || last.item.isLive || extending === last.uid) return;
  extending = last.uid;
  try {
    const songs = await similarSongs(last.item, s.queue.map((e) => e.item));
    const now = playerStore.get();
    if (currentEntry(now)?.uid !== last.uid || now.index !== now.queue.length - 1 || now.error || !playbackSettings.get().autoplay || songs.length === 0) return;
    playerStore.set({ queue: [...now.queue, ...songs.map((item) => ({ uid: newUid(), item, auto: true }))] });
    // Song inzwischen regulär zu Ende → gleich weiterspielen.
    if (TrackPlayer.getPlaybackState() === PlaybackState.Ended) {
      playerStore.set({ index: now.index + 1 });
      await loadCurrent({ autoplay: true });
    } else if (!now.loading) await prepareNext(loadToken);
  } catch {
    // Ohne Netz oder Treffer endet die Wiedergabe wie ohne Autoplay.
  } finally {
    if (extending === last.uid) extending = undefined;
    closeIfDone();
  }
}

// ─── Benachrichtigung schließen ──────────────────────

/** Leert den Player; erst dann nimmt Android die Benachrichtigung weg. Song und Warteschlange bleiben in der App. */
function close(position: number) {
  const entry = currentEntry();
  if (!entry || isPlaceholder()) return;
  rememberPosition();
  stopPauseTimer();
  closed = { uid: entry.uid, position: entry.item.isLive ? 0 : position };
  DlnaService.setPlaying(false);
  DownloadService.setPlaying(false);
  TrackPlayer.pause();
  TrackPlayer.clear();
  releaseWhenHidden();
}

/**
 * Leerer Player bei unsichtbarer App: Sitzung ganz beenden. Sonst bleibt bei Samsung eine leere Player-Kachel
 * („HomeBeat wird ausgeführt“) in den Schnelleinstellungen. Das nächste Abspielen richtet den Player neu ein,
 * `closed` merkt sich Song und Stelle.
 */
function releaseWhenHidden() {
  if (!setupDone || AppState.currentState === 'active' || isDlna() || isCasting() || isPlaceholder() || playerStore.get().loading) return;
  // Geöffnet, nichts gespielt, verlassen: auch dann bleibt sonst die leere Sitzung.
  if (!closed && currentEntry()) return;
  TrackPlayer.destroy();
  setupDone = false;
}

/** Warteschlange zu Ende und nichts Ähnliches mehr gefunden. */
function closeIfDone() {
  const s = playerStore.get();
  if (extending || closed || starting || s.loading || s.error || s.index < s.queue.length - 1 || TrackPlayer.getPlaybackState() !== PlaybackState.Ended) return;
  close(0);
}

/** Hörbücher behalten ihre gemerkte Stelle; am Ende der Warteschlange geht es von vorn los. */
const reopen = ({ position }: { position: number }) => loadCurrent({ autoplay: true, recovery: position > 0, startAt: position || undefined });

/** Nach 30 Minuten Pause verschwindet die Benachrichtigung. Ein eingestellter Sleep-Timer hat Vorrang. */
function startPauseTimer() {
  if (pauseTimer || closed || TrackPlayer.isPlaying() || playerStore.get().sleepTimer !== 'off') return;
  pauseTimer = true;
  TrackPlayer.sleepAfterTime(CLOSE_AFTER_PAUSE_SEC);
}

function stopPauseTimer() {
  if (!pauseTimer) return;
  pauseTimer = false;
  TrackPlayer.cancelSleepTimer();
}

/** Native Player ist zum nächsten Eintrag gewechselt (automatisch oder per Taste). */
function onTransition(mediaId: string | undefined, finished: boolean) {
  if (!mediaId) return;
  const s = playerStore.get();
  const cur = currentEntry(s);
  if (cur?.uid === mediaId) return;
  const idx = s.queue.findIndex((e) => e.uid === mediaId);
  if (idx < 0) return;
  if (cur && finished) onFinished(cur);
  playerStore.set({ index: idx, error: null, errorDetails: [] });
  const entry = s.queue[idx];
  const result = resolved.get(entry.uid);
  if (result) {
    stall = undefined;
    measured = { uid: entry.uid, entry: logStart({ song: songName(entry), message: 'vorgeladen', details: [...(result.timing ?? [])] }), stalls: 0 };
    countStart(entry.uid);
    publishNowPlaying(entry, result);
    if (isDlna()) void DlnaService.load(entry.item, result.stream, true);
  }
  applyVolume();
  recordPlay(entry).catch(() => undefined);
  if (SPEECH_TYPES.has(entry.item.type)) {
    getPosition(entry.item.id)
      .then((at) => at && currentEntry() === entry && AudioPlayerService.seekTo(at))
      .catch(() => undefined);
  }

  // Bereits gespielte Titel aus dem nativen Player entfernen (Fenster: aktuell + nächster)
  const activeIdx = TrackPlayer.getActiveMediaItemIndex() ?? 0;
  if (activeIdx > 0) TrackPlayer.removeMediaItems(0, activeIdx);
  const token = ++loadToken;
  applySleepTimerAfterLoad();
  void prepareNext(token);
  void checkLength();
}

/** Stream fiel während der Wiedergabe aus → denselben Weg erneuern, danach nächster Weg/nächste Quelle, gleiche Stelle. */
async function onPlaybackError(code: string, message: string) {
  const entry = currentEntry();
  if (!entry || isPlaceholder()) return;
  const a = attemptState(entry.uid);
  const way = a.lastKey;
  const failed = resolved.get(entry.uid);
  const position = TrackPlayer.getProgress().position;
  const line = `${way ?? '?'}: Player-Fehler (${code}): ${message}`;
  a.log.push(line);
  const report = logPlaybackError({ song: songName(entry), message: `Unterbrochen bei ${formatDuration(position)}`, details: [withoutToken(line)] });
  // Nebenher, damit die Musik nicht darauf wartet.
  if (failed && !entry.item.isLive) {
    void probeStream(failed).then((probe) => {
      a.log.push(`Prüfabruf nach dem Fehler: ${probe}`);
      report.details.push(withoutToken(`Prüfabruf nach dem Fehler: ${probe}`));
    });
  }
  const before = way === undefined ? undefined : a.renewed.get(way);
  const renew = way !== undefined && !failed?.stream.isLocal && (before === undefined || Math.abs(position - before) > RENEW_AGAIN_AFTER_SEC);
  if (renew) a.renewed.set(way, position);
  await recover(entry, position, renew, report);
}

/** Lädt den laufenden Song an derselben Stelle neu; ohne `renew` ohne den zuletzt genutzten Weg. */
async function recover(entry: QueueEntry, position: number, renew: boolean, report: PlaybackErrorEntry) {
  const a = attemptState(entry.uid);
  const started = Date.now();
  if (a.lastKey && !renew) a.exclude.add(a.lastKey);
  a.position = entry.item.isLive ? undefined : position;
  StreamResolver.invalidate(entry.item.id);
  if (a.lastKey === 'local:cache') {
    await PlayCache.remove(entry.item.id).catch(() => undefined); // beschädigte Datei
    if (entry !== currentEntry()) return; // inzwischen anderer Titel gewählt
  }
  a.recoveries++;
  if (a.recoveries > MAX_RECOVERIES_PER_ENTRY) {
    report.details.push('→ angehalten: zu viele Unterbrechungen');
    return failStop(entry, `Wiedergabefehler bei „${entry.item.title}“.`);
  }
  await loadCurrent({ autoplay: true, recovery: true, startAt: a.position });
  if (entry !== currentEntry()) return;
  report.details.push(playerStore.get().error ? '→ angehalten, kein Weg hat geklappt' : `→ weiter über ${a.lastKey} nach ${Date.now() - started} ms`);
}

/** Meldet der Player eine viel kürzere Länge als bekannt, läuft eine Hörprobe oder eine abgeschnittene Datei → anderer Weg. */
async function checkLength() {
  const s = playerStore.get();
  const entry = currentEntry(s);
  const result = entry && resolved.get(entry.uid);
  if (!result || s.loading || s.error || isPlaceholder() || entry.item.type !== 'track' || entry.item.isLive || result.attemptKey === 'local:datei') return;
  // Direkt nach dem Wechsel kann der Player noch den vorigen Song melden.
  if (TrackPlayer.getActiveMediaItem()?.mediaId !== entry.uid) return;
  const { position, duration } = progress();
  const expected = entry.item.durationSec ?? result.playedItem.durationSec ?? result.stream.durationSec;
  if (!isTooShort(duration, expected)) return;
  const line = `${result.attemptKey}: nur ${Math.round(duration)} von ${expected} s lang – Hörprobe, verworfen`;
  attemptState(entry.uid).log.push(line);
  await recover(entry, position, false, logPlaybackError({ song: songName(entry), message: 'Zu kurze Fassung', details: [line] }));
}

function onEnded() {
  // Beim Leeren meldet der Player ebenfalls „zu Ende“.
  if (closed || isPlaceholder()) return;
  const s = playerStore.get();
  const cur = currentEntry(s);
  if (cur && !s.error) onFinished(cur);
  if (s.index + 1 < s.queue.length) {
    playerStore.set({ index: s.index + 1 });
    void loadCurrent({ autoplay: true });
  } else if (!extending) void keepAwake(extendQueue().then(closeIfDone));
}

// ─── Lautsprecher & TV (Google Cast) ─────────────────

/** Stand beim Beginn des Verbindens: Danach meldet der Player schon die Stelle des anderen Geräts. */
let beforeCast: { uid: string; position: number; playing: boolean } | undefined;
let castState = castStore.get().state;

function onCastChange() {
  const { state } = castStore.get();
  if (state === castState) return;
  const was = castState;
  castState = state;
  const s = playerStore.get();
  const entry = currentEntry(s);
  if (!entry || closed) return;
  if (state === 'connecting') {
    beforeCast = { uid: entry.uid, position: TrackPlayer.getProgress().position, playing: TrackPlayer.isPlaying() };
  } else if (state === 'connected') {
    const before = beforeCast?.uid === entry.uid ? beforeCast : undefined;
    // Dateien vom Handy kann das Gerät nicht abspielen → denselben Song aus dem Netz holen. Streams übergibt der Player selbst.
    if (resolved.get(entry.uid)?.stream.isLocal) {
      void loadCurrent({ autoplay: before?.playing ?? TrackPlayer.isPlaying(), recovery: true, startAt: entry.item.isLive ? undefined : before?.position });
    } else if (!s.loading && !s.error) void prepareNext(++loadToken);
  } else if (was === 'connected') {
    TrackPlayer.pause(); // sonst spielte plötzlich das Handy laut weiter
  }
}

// ─── DLNA-Geräte im WLAN ─────────────────────────────

let dlnaState = dlnaStore.get().state;

function onDlnaChange() {
  const { state } = dlnaStore.get();
  if (state === dlnaState) return;
  const was = dlnaState;
  dlnaState = state;
  const entry = currentEntry();
  if (state === 'connected' && entry && !closed && !playerStore.get().error) {
    // Neu laden, weil das Gerät nicht jedes Format kann.
    void loadCurrent({ autoplay: TrackPlayer.isPlaying(), recovery: true, startAt: entry.item.isLive ? undefined : TrackPlayer.getProgress().position });
  } else if (was === 'connected') {
    TrackPlayer.pause(); // sonst spielte plötzlich das Handy laut weiter
    applyVolume();
  }
}

// ─── Schlaf-Timer ────────────────────────────────────

function applySleepTimerAfterLoad() {
  if (playerStore.get().sleepTimer === 'endOfTrack') {
    TrackPlayer.sleepAfterMediaItemAtIndex(TrackPlayer.getActiveMediaItemIndex() ?? 0);
  }
}

const streamingKey = () => {
  const { wifiQuality, mobileQuality, dataSaver, offlineMode } = playbackSettings.get();
  return [wifiQuality, mobileQuality, dataSaver, offlineMode].join();
};

// ─── Öffentliche API ─────────────────────────────────

export const AudioPlayerService = {
  /**
   * Sofort in der Wiedergabe-Sitzung: nur die Listener (verlangt @rntp/player, damit Ereignisse im Hintergrund ankommen).
   * Den Player selbst richtet erst `setup` ein. Ereignisse vorher stammen aus einer laufenden Sitzung ohne uns
   * (Android Auto spielt etwas) – ein neuer Titel richtet den Player dann ein, alles andere wird übergangen.
   */
  listen() {
    if (listening) return;
    listening = true;
    const ready =
      <T,>(handle: (e: T) => unknown) =>
      (e: T) =>
        setupDone ? handle(e) : undefined;
    TrackPlayer.addEventListener(Event.MediaItemTransition, (e) => {
      if (!setupDone && e.item?.mediaId) AudioPlayerService.setup('Wiedergabe');
      if (setupDone) onTransition(e.item?.mediaId, e.reason === 'auto');
    });
    if (IOS) TrackPlayer.addEventListener(Event.PlaybackProgressUpdated, ready(onProgressTick));
    TrackPlayer.addEventListener(Event.PlaybackError, ready((e) => keepAwake(onPlaybackError(e.code, e.message))));
    TrackPlayer.addEventListener(
      Event.PlaybackStateChanged,
      ready((e) => {
        noteBuffering(e.state);
        if (e.state === PlaybackState.Ended) onEnded();
        if (e.state === PlaybackState.Ready) void keepAwake(checkLength());
      }),
    );
    TrackPlayer.addEventListener(
      Event.IsPlayingChanged,
      ready(() => {
        rememberPosition();
        // Nur echte Pausen, nicht die kurzen Unterbrechungen beim Nachladen.
        if (TrackPlayer.isPlaying()) {
          stopPauseTimer();
          noteStart();
          DlnaService.setPlaying(true);
          DownloadService.setPlaying(true);
          void applyEqualizer();
        } else if (TrackPlayer.getPlaybackState() === PlaybackState.Ready) {
          DlnaService.setPlaying(false);
          DownloadService.setPlaying(false);
          startPauseTimer();
        }
      }),
    );
    TrackPlayer.addEventListener(
      Event.SleepTimerTriggered,
      ready(() => {
        if (pauseTimer) {
          pauseTimer = false;
          close(TrackPlayer.getProgress().position);
          return;
        }
        playerStore.set({ sleepTimer: 'off' });
        startPauseTimer();
      }),
    );
  },

  /** Ist in diesem Prozess ein Player eingerichtet? */
  hasPlayer: () => setupDone,

  /** Stelle wurde aus „Weiterhören“ gelöscht (`ids`, beim Hörbuch `bookId`): Ist die Folge geladen und pausiert, nicht gleich wieder merken. */
  forgetPosition(ids: readonly string[], bookId?: string) {
    const entry = currentEntry();
    if (entry && (ids.includes(entry.item.id) || (!!bookId && entry.context?.id === bookId))) forgotten = entry.uid;
  },

  /**
   * Richtet den Player ein (nur einmal wirksam; nach `releaseWhenHidden` wieder). Aufgerufen beim Start der Oberfläche,
   * vor jedem Laden eines Songs und wenn Android Auto etwas abspielt – nie von der Update-Prüfung im Hintergrund.
   */
  setup(reason: StartReason = 'Wiedergabe') {
    AudioPlayerService.listen();
    if (setupDone) return;
    setupDone = true;
    notePlayerSetup(reason);
    // Wirkt nur hier beim Einrichten – eine Änderung gilt ab dem nächsten Start der App oder nach `releaseWhenHidden`.
    // Ohne das Modul fehlt die Anruf-Erkennung und auch der Schalter (iOS, Einstellung aus einer Android-Sicherung).
    const mixWithOthers = !!LocalMusic && playbackSettings.get().mixWithOthers;
    TrackPlayer.setupPlayer({
      contentType: 'music',
      handleAudioBecomingNoisy: true,
      audioMixing: mixWithOthers ? 'mix' : 'exclusive',
      android: {
        wakeMode: 'network',
        taskRemovedBehavior: 'stop',
        // Beides braucht die Manifest-Einträge aus modules/devices (APK ab 0.5.0).
        ...(Devices && { cast: DEFAULT_CAST_RECEIVER_APP_ID, autoStartJs: true }),
        // Das Bild legt das Config-Plugin von expo-notifications unter diesem Namen an (app.json).
        notification: { channelId: 'wiedergabe', channelName: 'Wiedergabe', smallIcon: 'notification_icon' },
      },
      // Nur fürs iPhone: Fortschritt jede Sekunde, auch bei gesperrtem Bildschirm (siehe onProgressTick).
      ...(IOS && { progressSync: { intervalSeconds: 1 } }),
    });
    TrackPlayer.setCommands({
      capabilities: [PlayerCommand.PlayPause, PlayerCommand.Next, PlayerCommand.Previous, PlayerCommand.Seek, PlayerCommand.Stop],
    });
    TrackPlayer.registerRemoteHandlers({
      // Nach einem Fehler hält der native Player evtl. noch den vorigen Titel – „Play“ heißt dann „Erneut versuchen“.
      play: (cmd) => {
        if (playerStore.get().error) return AudioPlayerService.retry();
        if (closed) return reopen(closed);
        cmd.performDefault();
      },
      next: (cmd) => {
        if (isPlaceholder()) return;
        if (playerStore.get().error) return AudioPlayerService.next();
        const queue = TrackPlayer.getQueue();
        const active = TrackPlayer.getActiveMediaItemIndex() ?? 0;
        if (queue.length > active + 1) cmd.performDefault();
        else return AudioPlayerService.next();
      },
      seek: (cmd) => {
        lastSeek = Date.now();
        cmd.performDefault();
        DlnaService.seek(cmd.position);
      },
      stop: () => close(TrackPlayer.getProgress().position),
      previous: () => (isPlaceholder() ? undefined : AudioPlayerService.previous()),
    });
    callSubscription?.remove();
    callSubscription = mixWithOthers ? LocalMusic?.addListener('onCallChange', onCallChange) : undefined;
    if (subscribed) return;
    subscribed = true;
    castStore.subscribe(onCastChange);
    dlnaStore.subscribe(onDlnaChange);
    Devices?.addListener('onBluetoothConnected', () => {
      if (playbackSettings.get().bluetoothResume) AudioPlayerService.resume();
    });
    setInterval(rememberPosition, SAVE_POSITION_MS);
    let autoplay = playbackSettings.get().autoplay;
    let streaming = streamingKey();
    playbackSettings.subscribe(() => {
      applyVolume();
      if (autoplay !== playbackSettings.get().autoplay) {
        autoplay = !autoplay;
        const { queue, index, loading, error } = playerStore.get();
        // Aus: noch nicht gespielte ähnliche Songs verschwinden wieder. An: gleich welche suchen.
        if (!autoplay) playerStore.set({ queue: queue.filter((e, i) => i <= index || !e.auto) });
        if (!loading && !error) void prepareNext(++loadToken);
      }
      if (streaming === streamingKey()) return;
      streaming = streamingKey();
      // Der nächste Titel ist schon vorgeladen → mit der neuen Qualität noch einmal holen.
      const s = playerStore.get();
      if (currentEntry(s) && !s.loading && !s.error) void prepareNext(++loadToken);
    });
    AppState.addEventListener('change', (state) => {
      if (state === 'background') releaseWhenHidden();
    });
  },

  queueSession: () => session,

  /** Im Auto wurde etwas angetippt: laufende Ladevorgänge verwerfen, vom Platzhalter nur den angetippten Eintrag behalten. */
  beginCarSelection() {
    ++loadToken;
    ++session;
    playerStore.set({ loading: true, error: null, errorDetails: [] });
    const active = TrackPlayer.getActiveMediaItemIndex() ?? 0;
    const loaded = TrackPlayer.getQueue().length;
    if (loaded > active + 1) TrackPlayer.removeMediaItems(active + 1, loaded);
    if (active > 0) TrackPlayer.removeMediaItems(0, active);
  },

  /** Angetipptes gibt es nicht mehr (Liste im Auto war veraltet). */
  failCarSelection(message: string) {
    playerStore.set({ loading: false });
    TrackPlayer.pause();
    TrackPlayer.updateMetadata(TrackPlayer.getActiveMediaItemIndex() ?? 0, { title: message, artist: 'HomeBeat' });
  },

  /**
   * Spielt eine Liste ab Index `start` (z. B. Suchergebnisse, Playlist), den ersten Titel ab `startAt` Sekunden.
   * `context` = Album, Playlist, Künstler usw., zu dem die Liste gehört (für „Kürzlich gehört“).
   */
  async playItems(items: UnifiedItem[], start = 0, startAt?: number, context?: UnifiedItem): Promise<void> {
    const startItem = items[start];
    let playable = items.filter(
      (i) =>
        (i.type === 'track' || i.type === 'station' || i.type === 'audiobook' || i.type === 'podcast_episode' || i.type === 'mix') &&
        // Importierte Songs ohne Quelle nur, wenn sie selbst angetippt werden: Sonst hielte die Wiedergabe bei jedem an.
        (!i.unresolved || i === startItem),
    );
    if (playable.length === 0) return;
    const mine = ++session;
    if (playbackSettings.get().offlineMode) {
      // Sonst hielte die Wiedergabe beim ersten nicht gespeicherten Song an; der angetippte bleibt und meldet es.
      const cached = new Set((await listCachedPlays()).map((c) => c.track_id));
      const available = await Promise.all(playable.map((i) => i === startItem || onDevice(i, cached)));
      if (mine !== session) return;
      playable = playable.filter((_, n) => available[n]);
    }
    const startIdx = Math.max(0, playable.findIndex((i) => i === startItem));
    attempts.clear();
    resolved.clear();
    playerStore.set({ queue: playable.map((item) => ({ uid: newUid(), item, context })), index: startIdx });
    await loadCurrent({ autoplay: true, startAt });
  },

  /** Zeitmarke einer langen Aufnahme: läuft sie schon, nur springen, sonst dort starten. */
  async playAt(item: UnifiedItem, seconds: number): Promise<void> {
    const s = playerStore.get();
    if (currentEntry(s)?.item.id !== item.id || s.error || s.loading) return AudioPlayerService.playItems([item], 0, seconds);
    if (closed) return reopen({ position: seconds });
    AudioPlayerService.seekTo(seconds);
    TrackPlayer.play();
  },

  /** Hängt Titel an das Ende der Warteschlange an; mit `shuffle` werden sie unter die noch kommenden gemischt. */
  addToQueue(items: UnifiedItem[], { shuffle = false, context }: { shuffle?: boolean; context?: UnifiedItem } = {}) {
    const state = playerStore.get();
    // Ähnliche Songs von Autoplay stehen nur am Ende der Liste; kommt doch noch etwas dazu, fallen sie weg.
    const s = { ...state, queue: state.queue.filter((e, i) => i <= state.index || !e.auto) };
    const dropped = s.queue.length < state.queue.length;
    const added = items.map((item) => ({ uid: newUid(), item, context }));
    // Der nächste Titel bleibt, er ist im nativen Player schon vorgeladen.
    const keep = shuffle ? Math.min(s.index + 2, s.queue.length) : s.queue.length;
    const rest = [...s.queue.slice(keep), ...added];
    playerStore.set({ queue: [...s.queue.slice(0, keep), ...(shuffle ? shuffled(rest) : rest)] });
    // Beim Laden übernimmt das loadCurrent; nach einem Fehler darf nichts bereitliegen, das von selbst weiterläuft.
    if ((s.index === s.queue.length - 1 || dropped) && !s.loading && !s.error) void prepareNext(loadToken);
  },

  /** Springt zu einem Eintrag der Warteschlange. */
  async skipTo(index: number) {
    const s = playerStore.get();
    if (index < 0 || index >= s.queue.length || index === s.index) return;
    playerStore.set({ index });
    await loadCurrent({ autoplay: true });
  },

  removeFromQueue(index: number) {
    const s = playerStore.get();
    if (index === s.index || index < 0 || index >= s.queue.length) return;
    const queue = s.queue.filter((_, i) => i !== index);
    playerStore.set({ queue, index: index < s.index ? s.index - 1 : s.index });
    if (index === s.index + 1) void prepareNext(++loadToken);
  },

  /** „Erneut versuchen“: alle Wege für den aktuellen Song wieder freigeben und neu laden. */
  async retry() {
    const entry = currentEntry();
    if (!entry) return;
    const startAt = attempts.get(entry.uid)?.position;
    attempts.delete(entry.uid);
    deadWays.clear();
    StreamResolver.invalidate(entry.item.id);
    await loadCurrent({ autoplay: true, startAt });
  },

  /** Weiterspielen, falls etwas geladen ist und pausiert. */
  resume() {
    const s = playerStore.get();
    if (currentEntry(s) && !s.loading && !s.error && !TrackPlayer.isPlaying()) AudioPlayerService.togglePlayPause();
  },

  togglePlayPause() {
    if (!currentEntry()) return;
    if (playerStore.get().error) {
      void AudioPlayerService.retry();
      return;
    }
    if (closed) return void reopen(closed);
    if (TrackPlayer.isPlaying()) TrackPlayer.pause();
    else {
      const state = TrackPlayer.getPlaybackState();
      if (state === PlaybackState.Error || state === PlaybackState.Idle) void loadCurrent({ autoplay: true });
      else TrackPlayer.play();
    }
  },

  async next() {
    const s = playerStore.get();
    const cur = currentEntry(s);
    if (cur && TrackPlayer.getProgress().position < SKIP_THRESHOLD_SEC && !cur.item.isLive) {
      recordSkip(cur.item).catch(() => undefined);
    }
    if (s.index + 1 >= s.queue.length) return;
    const queue = TrackPlayer.getQueue();
    const active = TrackPlayer.getActiveMediaItemIndex() ?? 0;
    if (!s.error && queue[active + 1]?.mediaId === s.queue[s.index + 1].uid) {
      TrackPlayer.skipToNext(); // Übergang wird in onTransition verarbeitet
      return;
    }
    playerStore.set({ index: s.index + 1 });
    await loadCurrent({ autoplay: true });
  },

  async previous() {
    const s = playerStore.get();
    if (TrackPlayer.getProgress().position > 3 || s.index <= 0) {
      AudioPlayerService.seekTo(0);
      return;
    }
    playerStore.set({ index: s.index - 1 });
    await loadCurrent({ autoplay: true });
  },

  seekTo(seconds: number) {
    if (closed) closed.position = seconds;
    lastSeek = Date.now();
    TrackPlayer.seekTo(seconds);
    DlnaService.seek(seconds);
  },

  /** Sleep-Timer: Aus / 15 / 30 / 60 Min / Titelende (nativ in @rntp/player). */
  setSleepTimer(choice: SleepTimerChoice) {
    stopPauseTimer();
    playerStore.set({ sleepTimer: choice });
    if (choice === 'off') TrackPlayer.cancelSleepTimer();
    else if (choice === 'endOfTrack') TrackPlayer.sleepAfterMediaItemAtIndex(TrackPlayer.getActiveMediaItemIndex() ?? 0);
    else TrackPlayer.sleepAfterTime(choice * 60, { fadeOutSeconds: 10 });
  },

  /** Nur bei Hörbüchern und Podcasts wirksam. */
  setPlaybackSpeed(speed: number) {
    playerStore.set({ playbackSpeed: speed });
    const cur = currentEntry();
    if (cur && SPEECH_TYPES.has(cur.item.type) && !isDlna()) TrackPlayer.setPlaybackSpeed(speed);
  },

  /** Länge des laufenden Titels für die Anzeige; beim iPhone berichtigt. */
  displayDuration: (playerSec: number) => trueDuration(playerSec, knownDuration(currentEntry()), IOS),

  isSpeechContent(item: UnifiedItem | undefined): boolean {
    return !!item && SPEECH_TYPES.has(item.type);
  },
};
