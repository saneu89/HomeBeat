import TrackPlayer from '@rntp/player';

import type { UnifiedItem } from '@/types/UnifiedItem';

import Devices from '../../../modules/devices/index';
import { keepAwake } from '../background';
import { castStore } from '../castStore';
import { StreamResolver } from '../StreamResolver';
import { fetchWithTimeout } from '../streams/fetchUtils';
import { playerStore } from '../playerStore';
import type { ResolvedStream } from '../streams/types';
import { toast } from '../toastStore';
import { AV_TRANSPORT, RENDERING, didl, dlnaMedia, formatTime, parseDevice, parseTime, soapBody, syncAction, xmlValue, type DlnaDevice } from './protocol';
import { dlnaStore, isDlna } from './store';

/**
 * Wiedergabe auf DLNA-/UPnP-Geräten im WLAN (Fernseher, AV-Receiver, Lautsprecher, Sonos). Das Modul `devices` sucht
 * die Geräte und reicht die Songs über einen kleinen Webserver auf dem Handy weiter; gesteuert wird hier. Das Handy
 * spielt stumm mit, damit Warteschlange, Benachrichtigung und Songwechsel unverändert beim Player bleiben.
 */

/** Nach einem eigenen Befehl braucht das Gerät etwas, bis sein Zustand stimmt. */
const SETTLE_MS = 2500;
/** So lange darf ein Song brauchen, bis das Gerät ihn spielt. */
const START_LIMIT_MS = 25_000;
const MAX_MISSES = 4;

/** Läuft nacheinander, damit „Song laden“ und „Pause“ in der richtigen Reihenfolge ankommen. */
let chain: Promise<unknown> = Promise.resolve();
const inOrder = <T>(work: () => Promise<T>): Promise<T> => {
  const next = chain.then(work);
  chain = next.catch(() => undefined);
  return keepAwake(next);
};

let current: { item: UnifiedItem; started: boolean; pendingSeek: number | null; since: number } | null = null;
/** Was das Gerät zuletzt tun sollte. */
let wantPlaying = false;
let quietUntil = 0;
let misses = 0;
let ticking = false;
/** Pfad beim Webserver → Song, damit eine abgelaufene Adresse erneuert werden kann (wie KEEP in MediaServer.kt, etwas mehr). */
const served = new Map<string, UnifiedItem>();
const SERVED_KEEP = 8;

/** Der Webserver meldet 403/410 von der Quelle: frische Adresse holen; er wartet darauf höchstens 10 s. */
async function renew(path: string) {
  const item = served.get(path);
  if (!item || !Devices?.renewMedia) return;
  StreamResolver.invalidate(item.id);
  const { stream } = await StreamResolver.resolve(item);
  await Devices.renewMedia(path, stream.url, stream.headers ?? {});
}

/** Für Diagnose und Bericht: die letzten Anfragen des Geräts (ab APK 0.7.0). */
export function dlnaServerLog(): string[] {
  const lines = Devices?.mediaServerLog?.() ?? [];
  return lines.length > 0 ? ['DLNA-Webserver (letzte Anfragen des Geräts):', ...lines.map((l) => `  ${l}`)] : [];
}

async function command(device: DlnaDevice, service: typeof AV_TRANSPORT | typeof RENDERING, action: string, args: Record<string, string | number> = {}): Promise<string> {
  const res = await fetchWithTimeout(service === RENDERING ? device.volume! : device.control, {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `"${service}#${action}"` },
    body: soapBody(service, action, { InstanceID: 0, ...args }),
    timeoutMs: 6000,
    lan: true,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(xmlValue(text, 'errorDescription') ?? `HTTP ${res.status}`);
  return text;
}

const settle = () => {
  quietUntil = Date.now() + SETTLE_MS;
};
/** Beschreibungen, die schon gelesen sind. */
const seen = new Set<string>();
/** Verbundenes Gerät; nach dem Trennen laufen wartende Befehle ins Leere. */
const connected = () => (isDlna() ? dlnaStore.get().device : null);

async function readVolume(device: DlnaDevice): Promise<number | null> {
  const raw = xmlValue(await command(device, RENDERING, 'GetVolume', { Channel: 'Master' }), 'CurrentVolume')?.trim();
  const value = raw ? Number(raw) : NaN; // Number('') wäre 0
  return Number.isFinite(value) ? value : null;
}

async function found(location: string) {
  if (seen.has(location)) return;
  seen.add(location);
  try {
    const res = await fetchWithTimeout(location, { timeoutMs: 5000, lan: true });
    const device = res.ok ? parseDevice(await res.text(), location) : null;
    if (!device || dlnaStore.get().devices.some((d) => d.id === device.id)) return;
    dlnaStore.set({ devices: [...dlnaStore.get().devices, device].sort((a, b) => a.name.localeCompare(b.name)) });
  } catch {
    seen.delete(location); // beim nächsten Mal noch einmal versuchen
  }
}

async function tick() {
  const device = connected();
  if (!device || !current || ticking || playerStore.get().loading || Date.now() < quietUntil) return;
  ticking = true;
  const song = current;
  try {
    const state = xmlValue(await command(device, AV_TRANSPORT, 'GetTransportInfo'), 'CurrentTransportState') ?? '';
    const position = state === 'PLAYING' ? parseTime(xmlValue(await command(device, AV_TRANSPORT, 'GetPositionInfo'), 'RelTime')) : null;
    misses = 0;
    if (song !== current || Date.now() < quietUntil) return; // inzwischen anderer Song oder neuer Befehl
    if (state === 'PLAYING') song.started = true;
    const { position: local, duration } = TrackPlayer.getProgress();
    const action = syncAction({ state, device: position, local, duration, localPlaying: TrackPlayer.isPlaying(), isLive: song.item.isLive, started: song.started, pendingSeek: song.pendingSeek });
    switch (action.do) {
      case 'seekDevice':
        song.pendingSeek = null;
        DlnaService.seek(action.to);
        break;
      case 'seekLocal':
        TrackPlayer.seekTo(action.to);
        break;
      case 'play':
        wantPlaying = true;
        TrackPlayer.play();
        break;
      case 'pause':
        wantPlaying = false;
        TrackPlayer.pause();
        break;
      case 'none':
        if (wantPlaying && !song.started && Date.now() - song.since > START_LIMIT_MS) refuse(device, 'Das Gerät fängt nicht an zu spielen.');
    }
  } catch {
    if (++misses >= MAX_MISSES && connected() === device) {
      await DlnaService.disconnect();
      toast.show(`„${device.name}“ ist nicht mehr erreichbar.`, 4000);
    }
  } finally {
    ticking = false;
  }
}

function refuse(device: DlnaDevice, reason: string) {
  wantPlaying = false;
  TrackPlayer.pause();
  toast.show(`„${device.name}“ kann diesen Song nicht abspielen: ${reason}`, 5000);
}

// Ältere APKs (vor 0.6.0) haben das Modul ohne DLNA.
const supported = !!Devices?.searchDlna;
let listening = false;
function listen() {
  if (listening || !Devices) return;
  listening = true;
  Devices.addListener('onDlnaFound', ({ location }) => void found(location));
  Devices.addListener('onDlnaTick', () => void keepAwake(tick()));
  Devices.addListener('onMediaExpired', ({ path }) => void keepAwake(renew(path)).catch(() => undefined));
}

export const DlnaService = {
  supported,

  /** Nur solange das Auswahlfenster offen ist. */
  async search(on: boolean): Promise<void> {
    if (!supported) return;
    listen();
    if (on) {
      // Neu suchen, damit ausgeschaltete Geräte verschwinden; das verbundene zeigt das Fenster ohnehin.
      seen.clear();
      dlnaStore.set({ devices: [] });
    }
    await Devices?.searchDlna(on);
  },

  async connect(device: DlnaDevice): Promise<void> {
    listen();
    if (castStore.get().state !== 'none') await Devices?.disconnectCast();
    if (isDlna()) await DlnaService.disconnect();
    dlnaStore.set({ state: 'connecting', device });
    try {
      await command(device, AV_TRANSPORT, 'GetTransportInfo'); // antwortet es überhaupt?
      await Devices?.startMediaServer(device.host);
      misses = 0;
      current = null;
      dlnaStore.set({ state: 'connected' }); // AudioPlayerService lädt den laufenden Song dorthin
    } catch (e) {
      dlnaStore.set({ state: 'none', device: null });
      throw e;
    }
  },

  async disconnect(): Promise<void> {
    const { device } = dlnaStore.get();
    if (!device) return;
    current = null;
    wantPlaying = false;
    dlnaStore.set({ state: 'none', device: null });
    await inOrder(() => command(device, AV_TRANSPORT, 'Stop')).catch(() => undefined);
    // Inzwischen kann schon das nächste Gerät verbunden sein.
    if (!dlnaStore.get().device) await Devices?.stopMediaServer().catch(() => undefined);
  },

  /** Song auf das Gerät geben. */
  load(item: UnifiedItem, stream: ResolvedStream, play: boolean, startAt = 0): Promise<void> {
    const song = { item, started: false, pendingSeek: startAt > 1 ? startAt : null, since: Date.now() };
    current = song;
    wantPlaying = play;
    settle();
    return inOrder(async () => {
      const device = connected();
      const media = dlnaMedia(stream);
      if (!device || !media || !Devices || song !== current) return;
      try {
        const url = await Devices.serveMedia(stream.url, stream.headers ?? {}, media.mime, media.extension);
        served.set(new URL(url).pathname, item);
        for (const old of [...served.keys()].slice(0, Math.max(0, served.size - SERVED_KEEP))) served.delete(old);
        const set = () => command(device, AV_TRANSPORT, 'SetAVTransportURI', { CurrentURI: url, CurrentURIMetaData: didl(item, url, media.mime) });
        // Manche Geräte nehmen einen neuen Song erst nach „Stop“ an.
        await set().catch(async () => {
          await command(device, AV_TRANSPORT, 'Stop');
          await set();
        });
        if (song === current && wantPlaying) await command(device, AV_TRANSPORT, 'Play', { Speed: 1 });
        song.since = Date.now();
        settle();
      } catch (e) {
        if (song === current && connected() === device) refuse(device, e instanceof Error ? e.message : String(e));
      }
    });
  },

  /** Der Player auf dem Handy spielt oder pausiert – das Gerät soll folgen. */
  setPlaying(play: boolean): void {
    if (!isDlna() || !current || play === wantPlaying) return;
    wantPlaying = play;
    settle();
    void inOrder(async () => {
      const device = connected();
      if (device && play === wantPlaying) await command(device, AV_TRANSPORT, play ? 'Play' : 'Pause', play ? { Speed: 1 } : {});
      settle();
    }).catch(() => undefined); // der Abgleich holt den wahren Zustand
  },

  seek(seconds: number): void {
    if (!isDlna() || !current || current.item.isLive) return;
    if (!current.started) {
      current.pendingSeek = seconds;
      return;
    }
    settle();
    void inOrder(async () => {
      const device = connected();
      if (device) await command(device, AV_TRANSPORT, 'Seek', { Unit: 'REL_TIME', Target: formatTime(seconds) });
      settle();
    }).catch(() => undefined);
  },

  /** Lautstärke des Geräts (0–100); null = das Gerät nennt keine. */
  async getVolume(): Promise<number | null> {
    const device = connected();
    if (!device?.volume) return null;
    return inOrder(() => readVolume(device)).catch(() => null);
  },

  /**
   * Lautstärke um `step` (Prozentpunkte) ändern; liefert den Wert, den das Gerät danach meldet. null = es lässt sich
   * so nicht einstellen (Befehl abgelehnt oder Wert unverändert) – dann bitte am Gerät.
   */
  async changeVolume(step: number): Promise<number | null> {
    const device = connected();
    if (!device?.volume) return null;
    return inOrder(async () => {
      const now = await readVolume(device);
      if (now === null) return null;
      const next = Math.max(0, Math.min(100, now + step));
      if (next === now) return now;
      await command(device, RENDERING, 'SetVolume', { Channel: 'Master', DesiredVolume: next });
      const after = await readVolume(device);
      return after !== null && after !== now ? after : null;
    }).catch(() => null);
  },
};
