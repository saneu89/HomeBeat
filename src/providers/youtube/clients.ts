import type { Types } from 'youtubei.js';

import { remoteConfig } from '@/services/RemoteConfigService';

/**
 * InnerTube-Client-Typen (von youtubei.js unterstützt) für den Stream-Abruf, als Ausweichstufe:
 * Schlägt einer fehl, wird derselbe Song mit dem nächsten angefragt.
 * YTMUSIC (mit PO-Token) war auf dem Handy der einzige, der überhaupt URLs lieferte (Phase 1/2);
 * ANDROID_VR und TV lieferten dort LOGIN_REQUIRED, IOS und WEB_EMBEDDED sind ungetestet.
 */
const CLIENTS: readonly Types.InnerTubeClient[] = ['YTMUSIC', 'ANDROID_VR', 'TV', 'IOS', 'WEB_EMBEDDED'];

// shortcut: nur im Speicher, nach App-Neustart wieder Grundreihenfolge – in SQLite ablegen, falls das stört.
let lastSuccess: Types.InnerTubeClient | null = null;

/**
 * Reihenfolge für den nächsten Abruf: zuletzt erfolgreicher Client zuerst, dann die Grundreihenfolge –
 * aus der Fern-Konfiguration, falls gesetzt (nur bekannte Clients; nicht genannte folgen danach).
 * Abgeschaltete Wege filtert der StreamResolver.
 */
export function orderedClients(): Types.InnerTubeClient[] {
  const remote = (remoteConfig().youtubeClientOrder ?? []).filter((c): c is Types.InnerTubeClient => CLIENTS.includes(c as Types.InnerTubeClient));
  const base = [...remote, ...CLIENTS.filter((c) => !remote.includes(c))];
  return lastSuccess ? [lastSuccess, ...base.filter((c) => c !== lastSuccess)] : base;
}

export function noteClientSuccess(client: Types.InnerTubeClient): void {
  lastSuccess = client;
}
