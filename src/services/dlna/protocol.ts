import type { ResolvedStream } from '@/services/streams/types';

/**
 * UPnP/DLNA: Gerätebeschreibung lesen, Befehle bauen, Antworten auswerten (ohne Netz, Test: scripts/check-dlna.mts).
 * Die Antworten sind kleine, feste XML-Schnipsel – dafür genügen Suchmuster, ein XML-Leser wäre eine weitere Bibliothek.
 */
export interface DlnaDevice {
  id: string;
  name: string;
  description: string | null;
  host: string;
  /** Adresse für Abspielen, Pause, Springen. */
  control: string;
  /** Adresse für die Lautstärke; nicht jedes Gerät hat sie. */
  volume: string | null;
}

export const AV_TRANSPORT = 'urn:schemas-upnp-org:service:AVTransport:1';
export const RENDERING = 'urn:schemas-upnp-org:service:RenderingControl:1';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unescapeXml = (s: string) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
    hex || dec ? String.fromCodePoint(Math.min(0x10ffff, parseInt(hex ?? dec, hex ? 16 : 10))) : (ENTITIES[name] ?? all));
export const escapeXml = (s: string) =>
  // Steuerzeichen sind in XML verboten; manche Titel enthalten welche.
  // eslint-disable-next-line no-control-regex
  s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"']/g, (c) => `&${Object.keys(ENTITIES).find((k) => ENTITIES[k] === c)};`);

/** Inhalt des ersten Elements, auch mit Namensraum (`<u:CurrentVolume>`). */
export function xmlValue(xml: string, tag: string): string | null {
  const m = new RegExp(`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`, 'i').exec(xml);
  return m ? unescapeXml(m[1].trim()) : null;
}

/** Gerätebeschreibung → Gerät; null, wenn es nichts abspielen kann. */
export function parseDevice(xml: string, location: string): DlnaDevice | null {
  const base = new URL(location);
  const root = xmlValue(xml, 'URLBase') || location;
  const controlUrl = (service: string) => {
    for (const [block] of xml.matchAll(/<service>[\s\S]*?<\/service>/gi)) {
      if (!xmlValue(block, 'serviceType')?.includes(`:${service}:`)) continue;
      const path = xmlValue(block, 'controlURL');
      if (!path) continue;
      const url = new URL(path, root);
      // Befehle gehen nur an das Gerät selbst, egal was in der Beschreibung steht.
      if (url.protocol === 'http:' && url.hostname === base.hostname) return url.href;
    }
    return null;
  };
  const control = controlUrl('AVTransport');
  if (!control) return null;
  const maker = xmlValue(xml, 'manufacturer');
  const model = xmlValue(xml, 'modelName');
  return {
    id: xmlValue(xml, 'UDN') ?? location,
    // Sonos nennt den Raum, sonst stünde dort die IP-Adresse.
    name: xmlValue(xml, 'roomName') || xmlValue(xml, 'friendlyName') || model || base.hostname,
    description: [maker, model].filter(Boolean).join(' ') || null,
    host: base.hostname,
    control,
    volume: controlUrl('RenderingControl'),
  };
}

export function soapBody(service: string, action: string, args: Record<string, string | number>): string {
  const params = Object.entries(args).map(([k, v]) => `<${k}>${escapeXml(String(v))}</${k}>`).join('');
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
    `<s:Body><u:${action} xmlns:u="${service}">${params}</u:${action}></s:Body></s:Envelope>`
  );
}

/** Format für das Gerät; null = Format, das solche Geräte nicht abspielen (Opus, WebM, HLS). */
export function dlnaMedia({ url, mimeType, codec }: Pick<ResolvedStream, 'url' | 'mimeType' | 'codec'>): { mime: string; extension: string } | null {
  const hint = `${mimeType ?? ''} ${codec ?? ''} ${url.split(/[?#]/)[0].match(/\.(\w{2,4})$/)?.[1] ?? ''}`.toLowerCase();
  if (/webm|opus|ogg|vorbis|mpegurl|m3u8/.test(hint)) return null;
  if (/flac/.test(hint)) return { mime: 'audio/flac', extension: 'flac' };
  if (/wav/.test(hint)) return { mime: 'audio/wav', extension: 'wav' };
  if (/aacp|audio\/aac/.test(hint)) return { mime: 'audio/aac', extension: 'aac' };
  if (/mp4|m4a|mp4a|\baac\b/.test(hint)) return { mime: 'audio/mp4', extension: 'm4a' };
  return { mime: 'audio/mpeg', extension: 'mp3' };
}

const TIME = /^(\d+):(\d{2}):(\d{2})/;
/** „0:03:25“ → 205; „NOT_IMPLEMENTED“ und Ähnliches → null. */
export function parseTime(text: string | null): number | null {
  const m = TIME.exec(text ?? '');
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

/** Titelangaben (DIDL-Lite) für die Anzeige am Gerät; viele spielen ohne sie gar nicht. */
export function didl(song: { title: string; artist: string; album?: string; artworkUrl?: string; durationSec?: number }, url: string, mime: string): string {
  const art = song.artworkUrl?.startsWith('http') ? `<upnp:albumArtURI>${escapeXml(song.artworkUrl)}</upnp:albumArtURI>` : '';
  const album = song.album ? `<upnp:album>${escapeXml(song.album)}</upnp:album>` : '';
  const duration = song.durationSec ? ` duration="${formatTime(song.durationSec)}"` : '';
  return (
    '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">' +
    `<item id="0" parentID="-1" restricted="1"><dc:title>${escapeXml(song.title)}</dc:title><dc:creator>${escapeXml(song.artist)}</dc:creator>` +
    `<upnp:artist>${escapeXml(song.artist)}</upnp:artist>${album}${art}<upnp:class>object.item.audioItem.musicTrack</upnp:class>` +
    `<res protocolInfo="http-get:*:${mime}:DLNA.ORG_OP=01"${duration}>${escapeXml(url)}</res></item></DIDL-Lite>`
  );
}

export interface SyncInput {
  /** Zustand laut Gerät, z. B. „PLAYING“. */
  state: string;
  /** Stelle auf dem Gerät und auf dem Handy in Sekunden. */
  device: number | null;
  local: number;
  duration: number;
  localPlaying: boolean;
  isLive: boolean;
  /** Das Gerät hat diesen Song schon einmal gespielt. */
  started: boolean;
  /** Sprung, der erst geht, wenn das Gerät spielt. */
  pendingSeek: number | null;
}
export type SyncAction = { do: 'none' | 'pause' | 'play' } | { do: 'seekDevice' | 'seekLocal'; to: number };

const DRIFT_SEC = 2;
const NEAR_END_SEC = 10;

/**
 * Das Handy spielt stumm mit und steuert Warteschlange, Benachrichtigung und Songwechsel. Diese Funktion gleicht es
 * mit dem Gerät ab; bei der Stelle und bei Pause am Gerät hat das Gerät recht.
 */
export function syncAction(s: SyncInput): SyncAction {
  if (s.state === 'PLAYING') {
    if (s.pendingSeek !== null) return { do: 'seekDevice', to: s.pendingSeek };
    if (!s.localPlaying) return { do: 'play' };
    if (!s.isLive && s.device !== null && Math.abs(s.device - s.local) > DRIFT_SEC) return { do: 'seekLocal', to: s.device };
    return { do: 'none' };
  }
  if (!s.localPlaying || !s.started) return { do: 'none' };
  if (s.state === 'PAUSED_PLAYBACK') return { do: 'pause' };
  // Gerät ist etwas früher fertig: Das Handy spielt die letzten Sekunden zu Ende und wechselt dann selbst.
  if ((s.state === 'STOPPED' || s.state === 'NO_MEDIA_PRESENT') && (s.isLive || s.duration <= 0 || s.duration - s.local > NEAR_END_SEC)) return { do: 'pause' };
  return { do: 'none' };
}
