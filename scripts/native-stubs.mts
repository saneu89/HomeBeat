// Für Selbsttests: native Module durch Ersatz austauschen (nach ts-hooks.mjs importieren).
// expo-sqlite → echtes SQLite im Speicher, @rntp/player → merkt sich nur die Warteschlange, Rest → leer.
import { registerHooks } from 'node:module';

const js = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;
const stubs: Record<string, string> = {
  'expo-sqlite': new URL('./expo-sqlite-stub.mts', import.meta.url).href,
  'expo-haptics': js('export const ImpactFeedbackStyle = {}; export const impactAsync = async () => undefined;'),
  // `setNetwork({ type: 'CELLULAR' })` meldet einen Netzwechsel an alle Beobachter.
  'expo-network': js(`
    export const NetworkStateType = { NONE: 'NONE', WIFI: 'WIFI', CELLULAR: 'CELLULAR', ETHERNET: 'ETHERNET', UNKNOWN: 'UNKNOWN' };
    let state = { type: 'WIFI', isConnected: true };
    const listeners = new Set();
    export const getNetworkStateAsync = async () => state;
    export const addNetworkStateListener = (l) => { listeners.add(l); return { remove: () => listeners.delete(l) }; };
    export const setNetwork = (next) => { state = { isConnected: true, ...next }; listeners.forEach((l) => l(state)); };`),
  // `device.granted` = Berechtigung erteilt, `device.answer` = Antwort auf die Nachfrage.
  'react-native': js(`
    export const device = { granted: false, answer: 'granted' };
    export const AppRegistry = { tasks: {}, registerHeadlessTask: (name, provider) => { AppRegistry.tasks[name] = provider(); } };
    export const AppState = {
      currentState: 'active',
      listeners: [],
      /** AppState.change('background') meldet allen Listenern den neuen Zustand. */
      change: (state) => { AppState.currentState = state; AppState.listeners.forEach((l) => l(state)); },
      addEventListener: (_, l) => { AppState.listeners.push(l); return { remove() {} }; },
    };
    export const Platform = { OS: 'android', Version: 34 };
    export const PermissionsAndroid = {
      PERMISSIONS: { READ_MEDIA_AUDIO: 'audio', READ_EXTERNAL_STORAGE: 'storage' },
      check: async () => device.granted,
      request: async () => { device.granted = device.answer === 'granted'; return device.answer; },
    };`),
  // Musikdateien des nativen Moduls „LocalMusic“; `fail` lässt das Lesen scheitern.
  'expo': js(`
    export const music = { files: [], fail: false, callListeners: [] };
    /** Modul „Devices“: native.emit('onCastChange', …), native.work = angefangene Arbeiten. */
    export const native = { on: {}, work: [], ended: 0, emit: (event, data) => native.on[event]?.(data) };
    const devices = {
      beginWork: async (id) => { native.work.push(id); },
      endAllWork: async () => { native.ended++; },
      searchDlna: async (on) => { native.searching = on; },
      startMediaServer: async (host) => { native.server = host; },
      serveMedia: async (uri, headers, mime, extension) => { native.served = { uri, mime }; return 'http://handy:1/lied.' + extension; },
      renewMedia: async (path, uri) => { native.renewed = { path, uri }; },
      stopMediaServer: async () => { native.server = null; },
      disconnectCast: async () => undefined,
      addListener: (event, l) => { native.on[event] = l; },
    };
    /** Modul „HomeBeatSystem“: system.card = eingelegte SD-Karte, system.equalizer = zuletzt gesetzte Werte. */
    export const system = { card: null, equalizer: null };
    const homebeatSystem = {
      setEqualizer: async (gains) => { system.equalizer = gains; return true; },
      systemColors: () => null,
      sdCard: () => system.card,
    };
    /** Mikrofon von expo-audio: \`audio.module\` vor dem Import setzen (check-shazam), sonst fehlt es wie in älteren APKs. */
    export const audio = { module: null };
    export const requireOptionalNativeModule = (name) => name === 'Devices' ? devices : name === 'HomeBeatSystem' ? homebeatSystem : name === 'ExpoAudio' ? audio.module : ({ getMusic: async () => { if (music.fail) throw new Error('kaputt'); return music.files; }, addListener: (event, l) => { const entry = { event, l }; music.callListeners.push(entry); return { remove: () => { music.callListeners = music.callListeners.filter((e) => e !== entry); } }; } });`),
  // Dateien im Speicher; `picker` = Auswahlfenster, `files`/`disk` für die Download-Tests.
  'expo-file-system': new URL('./expo-file-system-stub.mts', import.meta.url).href,
  // `notes.granted` = Erlaubnis; `notes.shown` = gezeigte bzw. geplante Mitteilungen; `notes.presented` = sichtbare (auch fremde).
  'expo-notifications': js(`
    export const notes = { granted: false, answer: true, shown: [], presented: [] };
    export const getPresentedNotificationsAsync = async () => notes.presented;
    export const dismissNotificationAsync = async (id) => { notes.presented = notes.presented.filter((n) => n.request.identifier !== id); };
    export const AndroidImportance = { DEFAULT: 3 }, SchedulableTriggerInputTypes = { DATE: 'date' };
    export const setNotificationHandler = () => {}, setNotificationChannelAsync = async () => {};
    export const getPermissionsAsync = async () => ({ granted: notes.granted });
    export const requestPermissionsAsync = async () => ({ granted: notes.granted = notes.answer });
    export const getAllScheduledNotificationsAsync = async () => [];
    export const scheduleNotificationAsync = async (n) => { notes.shown.push(n); };
    export const cancelScheduledNotificationAsync = async (id) => { notes.shown = notes.shown.filter((n) => n.identifier !== id); };`),
  'expo-task-manager': js('export const tasks = {}; export const defineTask = (name, run) => { tasks[name] = run; }; export const isTaskRegisteredAsync = async () => true;'),
  'expo-background-task': js(`
    export const background = { registered: null };
    export const BackgroundTaskResult = { Success: 1, Failed: 2 };
    export const registerTaskAsync = async (_, o) => { background.registered = o; };
    export const unregisterTaskAsync = async () => { background.registered = null; };`),
  // `updates.available` = Kennung des Updates auf dem Server.
  'expo-updates': js(`
    export const updates = { available: null, checks: 0, fail: false };
    export const isEnabled = true;
    export const checkForUpdateAsync = async () => { updates.checks++; if (updates.fail) throw new Error('kein Netz'); return { isAvailable: !!updates.available }; };
    export const fetchUpdateAsync = async () => ({ isNew: true, manifest: { id: updates.available } });`),
  'expo-constants': js("export default { expoConfig: { version: '0.6.0' } };"),
  'expo-router': js('export const pushed = []; export const router = { push: (r) => pushed.push(r) };'),
  '@rntp/player': js(`
    const names = new Proxy({}, { get: (_, k) => k });
    export const DEFAULT_CAST_RECEIVER_APP_ID = 'CC1AD845';
    export const Event = names, PlaybackState = names, PlayerCommand = names;
    export const player = { queue: [], active: 0, seeks: [], playing: false, volume: 1, sleep: null, position: 0, duration: 0, state: 'Ready', on: {} };
    /** Meldet ein Ereignis des Players, z. B. emit('MediaItemTransition', { item, reason: 'auto' }). */
    export const emit = (event, data) => (player.on[event] ?? []).map((l) => l(data));
    export default new Proxy({
      setMediaItems: (items) => { player.queue = items; player.active = 0; },
      addMediaItem: (item) => { player.queue.push(item); },
      removeMediaItems: (from, to) => { player.queue.splice(from, to - from); },
      getQueue: () => [...player.queue],
      getActiveMediaItemIndex: () => player.active,
      getProgress: () => ({ position: player.position, duration: player.duration, buffered: player.buffered ?? 0 }),
      getPlaybackState: () => player.state,
      addEventListener: (event, l) => { (player.on[event] ??= []).push(l); },
      getActiveMediaItem: () => player.queue[player.active],
      isPlaying: () => player.playing,
      setupPlayer: (config) => { player.config = config; player.setups = (player.setups ?? 0) + 1; },
      destroy: () => { player.destroyed = (player.destroyed ?? 0) + 1; player.queue = []; player.playing = false; },
      registerPlaybackSession: (session) => session(),
      registerRemoteHandlers: (h) => { player.remote = h; },
      setBrowseTree: (menu) => { player.menu = menu; },
      updateMetadata: (i, m) => Object.assign(player.queue[i], m),
      seekTo: (s) => { player.seeks.push(s); },
      play: () => { player.playing = true; },
      pause: () => { player.playing = false; },
      clear: () => { player.queue = []; },
      sleepAfterTime: (s) => { player.sleep = s; },
      cancelSleepTimer: () => { player.sleep = null; },
      setVolume: (v) => { player.volume = v; },
    }, { get: (t, k) => t[k] ?? (() => undefined) });`),
  // `observe.reports` = gemeldete Fehler, `observe.consent` = letzte Zustimmung, `observe.dispatched` = Absendungen.
  'expo-observe': js(`
    export const observe = { reports: [], events: [], consent: null, config: null, dispatched: 0 };
    export const Observe = {
      configure: (c) => { observe.config = c; },
      reportError: (error, options) => { observe.reports.push({ name: error.name, message: error.message, stack: error.stack, attributes: options?.attributes ?? {} }); },
      setConsent: async (c) => { observe.consent = c; },
      dispatchEvents: async () => { observe.dispatched++; },
      logEvent: (name, options) => { observe.events.push({ name, attributes: options?.attributes ?? {} }); },
    };
    export const ObserveRoot = ({ children }) => children;`),
};

Object.assign(globalThis, { __DEV__: true });

registerHooks({
  resolve: (spec, ctx, next) => (stubs[spec] ? { url: stubs[spec], shortCircuit: true } : next(spec, ctx)),
});
