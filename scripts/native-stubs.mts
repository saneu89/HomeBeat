// Für Selbsttests: native Module durch Ersatz austauschen (nach ts-hooks.mjs importieren).
// expo-sqlite → echtes SQLite im Speicher, @rntp/player → merkt sich nur die Warteschlange, Rest → leer.
import { registerHooks } from 'node:module';

const js = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;
const stubs: Record<string, string> = {
  'expo-sqlite': new URL('./expo-sqlite-stub.mts', import.meta.url).href,
  'expo-haptics': js('export const ImpactFeedbackStyle = {}; export const impactAsync = async () => undefined;'),
  'expo-network': js("export const NetworkStateType = {}; export const getNetworkStateAsync = async () => ({ type: 'WIFI' });"),
  'react-native': js("export const Platform = { OS: 'android' };"),
  // Auswahlfenster: `picker.files` = gewählte Dateien, `picker.saved` = gespeicherte (null = abgebrochen).
  'expo-file-system': js(`
    export const picker = { files: [], saved: [], cancel: false };
    export class File { static pickFileAsync = async () => picker.cancel ? { canceled: true, result: null } : { canceled: false, result: picker.files.map((f) => ({ uri: f.uri, size: f.bytes.length, bytes: async () => f.bytes })) }; }
    export class Directory { static pickDirectoryAsync = async () => {
      if (picker.cancel) throw Object.assign(new Error('The file picker was cancelled by the user'), { code: 'ERR_PICKER_CANCELLED' });
      return { createFile: (name) => ({ write: async (text) => void picker.saved.push({ name, text }) }) };
    }; }`),
  'expo-router': js('export const pushed = []; export const router = { push: (r) => pushed.push(r) };'),
  '@rntp/player': js(`
    const names = new Proxy({}, { get: (_, k) => k });
    export const Event = names, PlaybackState = names, PlayerCommand = names;
    export const player = { queue: [], active: 0, seeks: [], playing: false };
    export default new Proxy({
      setMediaItems: (items) => { player.queue = items; player.active = 0; },
      addMediaItem: (item) => { player.queue.push(item); },
      removeMediaItems: (from, to) => { player.queue.splice(from, to - from); },
      getQueue: () => [...player.queue],
      getActiveMediaItemIndex: () => player.active,
      getProgress: () => ({ position: 0 }),
      seekTo: (s) => { player.seeks.push(s); },
      play: () => { player.playing = true; },
      pause: () => { player.playing = false; },
    }, { get: (t, k) => t[k] ?? (() => undefined) });`),
};

Object.assign(globalThis, { __DEV__: true });

registerHooks({
  resolve: (spec, ctx, next) => (stubs[spec] ? { url: stubs[spec], shortCircuit: true } : next(spec, ctx)),
});
