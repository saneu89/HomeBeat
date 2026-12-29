/**
 * PO-Token (Proof of Origin) für YouTube-Streams (GVS), erzeugt auf dem Gerät.
 *
 * BotGuard (Googles Prüf-VM) braucht eine echte Browser-Umgebung → unsichtbare WebView
 * (src/components/PoTokenWebView.tsx), Seite mit Ursprung https://www.youtube.com.
 * Ablauf wie NewPipe (PoTokenWebView/JavaScriptUtil, nur als Vorbild gelesen, Dez. 2026):
 *   1. App (nicht die WebView): Challenge per POST https://www.youtube.com/api/jnn/v1/Create,
 *      Antwort ggf. entschlüsseln (Base64, jedes Byte +97) → Interpreter-Skript als Text, Programm, globaler Name
 *   2. WebView: Interpreter per new Function ausführen, `vm.a(program, …)`, Snapshot mit webPoSignalOutput
 *   3. App: Integritäts-Token per POST api/jnn/v1/GenerateIT (TTL, 10 min Puffer)
 *   4. WebView: Minter aus webPoSignalOutput[0] → Token je Video-ID
 * Die WebView lädt selbst nichts aus dem Netz (NewPipe: blockNetworkLoads). Für jeden neuen Minter wird sie neu geladen.
 * Diese Datei ist UI-frei; die WebView meldet sich über registerPoTokenWebView an.
 */

import { Platform } from 'react-native';

import { notePoToken } from '@/services/playbackStats';
import { fetchWithTimeout } from '@/services/streams/fetchUtils';

/** Öffentliche Werte (BotGuard-Schlüssel der YouTube-Webseite, auch in BgUtils/NewPipe). */
const GOOG_API_KEY = 'AIzaSyDyT5W0Jh49F30Pqqtyfdf7pDLFKLJoAnw';
const REQUEST_KEY = 'O43z0dpjhgX20SCx4KAo';
/** Desktop-Chrome wie NewPipe – für die WebView und die beiden Abrufe. Nicht unter iOS: Dort meldet die WebView ihre echte Kennung (WebKit). */
export const PO_TOKEN_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const JNN_HEADERS = {
  'User-Agent': PO_TOKEN_USER_AGENT,
  Accept: 'application/json',
  'Content-Type': 'application/json+protobuf',
  'x-goog-api-key': GOOG_API_KEY,
  'x-user-agent': 'grpc-web-javascript/0.1',
};

/** Läuft in der WebView (normales Browser-JS, kein Netz). Antworten per ReactNativeWebView.postMessage. */
export const PO_TOKEN_HTML = `<!doctype html><html><head><meta charset="utf-8"></head><body><script>
(function () {
  var signals = null;
  var minter = null;
  function reply(id, ok, value) {
    window.ReactNativeWebView.postMessage(JSON.stringify({ id: id, ok: ok, value: value }));
  }
  function fail(id, e) { reply(id, false, String((e && e.message) || e)); }
  function b64ToU8(b) {
    var s = atob(b.replace(/-/g, '+').replace(/_/g, '/').replace(/\\./g, '='));
    var u = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u;
  }
  function u8ToB64Url(u) {
    var s = '';
    for (var i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
    return btoa(s).replace(/\\+/g, '-').replace(/\\//g, '_');
  }
  function waitFor(get, what) {
    return new Promise(function (res, rej) {
      var n = 0;
      var t = setInterval(function () {
        var v = get();
        if (v) { clearInterval(t); res(v); }
        else if (++n > 10000) { clearInterval(t); rej(new Error(what + ': Zeitüberschreitung')); }
      }, 1);
    });
  }
  window.hbRunBotGuard = async function (id, c) {
    try {
      signals = null; minter = null;
      new Function(c.script)();
      var vm = window[c.globalName];
      if (!vm || !vm.a) throw new Error('BotGuard nicht verfügbar');
      var snapshotFn = null;
      var noop = function () {};
      vm.a(c.program, function (fn) { snapshotFn = fn; }, true, undefined, noop, [[], []]);
      var snap = await waitFor(function () { return snapshotFn; }, 'BotGuard-Start');
      var out = [];
      var bgResponse = await new Promise(function (res) { snap(res, [undefined, undefined, out, undefined]); });
      signals = out;
      reply(id, true, bgResponse);
    } catch (e) { fail(id, e); }
  };
  window.hbSetIntegrityToken = async function (id, it) {
    try {
      if (!signals || !signals[0]) throw new Error('BotGuard: kein Minter (PMD)');
      var m = await signals[0](b64ToU8(it));
      if (typeof m !== 'function') throw new Error('BotGuard: Minter ungültig (APF)');
      minter = m;
      reply(id, true, null);
    } catch (e) { fail(id, e); }
  };
  window.hbUserAgent = function (id) { reply(id, true, navigator.userAgent); };
  window.hbMint = async function (id, identifier) {
    try {
      if (!minter) throw new Error('Minter nicht bereit');
      var t = await minter(new TextEncoder().encode(identifier));
      if (!(t instanceof Uint8Array)) throw new Error('Token ungültig (ODM)');
      reply(id, true, u8ToB64Url(t));
    } catch (e) { fail(id, e); }
  };
})();
</script></body></html>`;

type Runner = (js: string) => void;

let runner: Runner | null = null;
let reloadWebView: (() => void) | null = null;
/** true, solange die geladene Seite noch keinen BotGuard-Lauf hatte. */
let freshPage = false;
let readyWaiters: (() => void)[] = [];
let nextId = 1;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
let minterUntil = 0;
let initPromise: Promise<void> | null = null;

/** Von der WebView nach dem Laden aufgerufen (run = JS ausführen, reload = Seite neu laden); null beim Entfernen. */
export function registerPoTokenWebView(run: Runner | null, reload?: () => void): void {
  runner = run;
  reloadWebView = run ? (reload ?? null) : reloadWebView;
  freshPage = !!run;
  resetPoToken(); // neue Seite = neuer Minter nötig
  if (run) {
    readyWaiters.forEach((w) => w());
    readyWaiters = [];
  }
}

/** Antwort aus der WebView (onMessage). */
export function handlePoTokenMessage(data: string): void {
  let msg: { id?: number; ok?: boolean; value?: unknown };
  try {
    msg = JSON.parse(data);
  } catch {
    return;
  }
  const p = msg.id !== undefined ? pending.get(msg.id) : undefined;
  if (!p) return;
  pending.delete(msg.id!);
  clearTimeout(p.timer);
  if (msg.ok) p.resolve(msg.value);
  else p.reject(new Error(String(msg.value)));
}

function waitForWebView(timeoutMs: number): Promise<Runner> {
  if (runner) return Promise.resolve(runner);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('PO-Token: WebView nicht bereit (App im Hintergrund?)')), timeoutMs);
    readyWaiters.push(() => {
      clearTimeout(timer);
      resolve(runner!);
    });
  });
}

async function call<T>(fn: 'hbRunBotGuard' | 'hbSetIntegrityToken' | 'hbMint' | 'hbUserAgent', arg: unknown, timeoutMs: number): Promise<T> {
  const run = await waitForWebView(5000);
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`PO-Token: ${fn} Zeitüberschreitung`));
    }, timeoutMs);
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
    run(`window.${fn}(${id}, ${JSON.stringify(arg)}); true;`);
  });
}

/** Versuch 26.12.2026: Unter iOS lieferte die Chrome-Kennung nur PO-Token, die YouTube ablehnt; dort deshalb die echte der WebView. */
let webViewUserAgent: string | null = null;
async function userAgent(): Promise<string> {
  if (Platform.OS !== 'ios') return PO_TOKEN_USER_AGENT;
  webViewUserAgent ??= await call<string>('hbUserAgent', null, 2000);
  return webViewUserAgent;
}

/** Für die Diagnose: Kennung, Länge des Integritäts-Tokens je Versuch der letzten Vorbereitung (nie die Token selbst). */
let minterInfo: { userAgent: string; lengths: number[]; at: number; error?: string } | null = null;

export function poTokenDiagnostics(): string[] {
  if (!minterInfo) return ['  PO-Token: noch nicht vorbereitet'];
  const { userAgent: ua, lengths, at, error } = minterInfo;
  return [
    `  PO-Token-Kennung: ${ua}`,
    `  PO-Token: ${lengths.length} Versuch(e) um ${new Date(at).toLocaleTimeString('de-DE')}, Integritäts-Token ${lengths.join(', ') || '–'} Zeichen (gut: ${GOOD_INTEGRITY_LENGTH})${error ? ` – ${error}` : ''}`,
  ];
}

async function postJnn(method: 'Create' | 'GenerateIT', body: unknown[], ua: string): Promise<unknown[]> {
  const res = await fetchWithTimeout(`https://www.youtube.com/api/jnn/v1/${method}`, {
    timeoutMs: 8000,
    method: 'POST',
    headers: { ...JNN_HEADERS, 'User-Agent': ua },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`PO-Token: ${method} HTTP ${res.status}`);
  const data: unknown = await res.json();
  if (!Array.isArray(data)) throw new Error(`PO-Token: ${method} – unerwartete Antwort`);
  return data;
}

/** Create-Antwort: [challenge] oder [?, verschlüsselte challenge] (Base64-Variante, jedes Byte +97, dann UTF-8-JSON). */
export function parseChallenge(data: unknown[]): { script: string; program: string; globalName: string } {
  let c = data[0];
  if (typeof data[1] === 'string') {
    const bin = atob(data[1].replace(/-/g, '+').replace(/_/g, '/').replace(/\./g, '='));
    const bytes = Uint8Array.from(bin, (ch) => (ch.charCodeAt(0) + 97) & 0xff);
    c = JSON.parse(new TextDecoder().decode(bytes));
  }
  if (!Array.isArray(c)) throw new Error('PO-Token: Challenge unlesbar');
  const firstString = (v: unknown) => (Array.isArray(v) ? v.find((x): x is string => typeof x === 'string') : undefined);
  const script = firstString(c[1]);
  const [program, globalName] = [c[4], c[5]];
  if (!script || typeof program !== 'string' || typeof globalName !== 'string') {
    throw new Error('PO-Token: Challenge ohne Interpreter/Programm');
  }
  return { script, program, globalName };
}

/**
 * Nur Minter aus einem Integritäts-Token dieser Länge liefern PO-Token, die YouTube annimmt (gemessen 18.12.2026: 84 Zeichen →
 * PO-Token mit 116 Zeichen, 6 von 6 gehen; 88 Zeichen → 120 oder 124, 8 von 8 bekommen ab etwa 1 MB HTTP 403). Welche Sorte
 * kommt, ist Zufall; ohne Prüfung bliebe ein schlechter 12 Stunden in Gebrauch.
 */
const GOOD_INTEGRITY_LENGTH = 84;
const MAX_TRIES = 8;
const TRY_MS = 6000;
/** Kam nur die schlechte Sorte (oder hat YouTube die Länge geändert), gilt der Minter nur kurz. */
const DOUBTFUL_MS = 5 * 60_000;

/** Ein neuer Minter in einer frischen Seite (wie NewPipe). */
async function createMinter(lengths: number[]): Promise<{ good: boolean; ttl: number }> {
  if (!freshPage && reloadWebView) {
    runner = null;
    reloadWebView();
  }
  await waitForWebView(10_000);
  freshPage = false;
  const ua = await userAgent();
  minterInfo = { userAgent: ua, lengths, at: Date.now() };
  const challenge = parseChallenge(await postJnn('Create', [REQUEST_KEY], ua));
  const bgResponse = await call<string>('hbRunBotGuard', challenge, 15_000);
  const it = await postJnn('GenerateIT', [REQUEST_KEY, bgResponse], ua);
  if (typeof it[0] !== 'string') throw new Error('PO-Token: GenerateIT ohne Integritäts-Token');
  lengths.push(it[0].length);
  notePoToken(it[0].length === GOOD_INTEGRITY_LENGTH ? 'gut' : 'schlecht'); // nur die Länge, nie der Token
  await call<null>('hbSetIntegrityToken', it[0], 10_000);
  return { good: it[0].length === GOOD_INTEGRITY_LENGTH, ttl: typeof it[1] === 'number' ? it[1] : 3600 };
}

/** Bereitet den Minter vor, falls er fehlt oder abläuft. */
export async function ensureMinter(): Promise<void> {
  if (Date.now() < minterUntil) return;
  initPromise ??= (async () => {
    const started = Date.now();
    const lengths: number[] = [];
    let minter = await createMinter(lengths).catch((e: unknown) => {
      if (minterInfo) minterInfo.error = e instanceof Error ? e.message : String(e);
      notePoToken('fehler');
      throw e;
    });
    for (let i = 1; !minter.good && i < MAX_TRIES && Date.now() - started < TRY_MS; i++) minter = await createMinter(lengths);
    // 10 Minuten vor Ablauf erneuern (NewPipe), mindestens 5 Minuten verwenden.
    minterUntil = Date.now() + (minter.good ? Math.max(300, minter.ttl - 600) * 1000 : DOUBTFUL_MS);
  })().finally(() => {
    initPromise = null;
  });
  await initPromise;
}

/** Verwirft den Minter – der nächste Abruf holt eine neue BotGuard-Challenge (Ausweichstufe „frischer PO-Token“). */
export function resetPoToken(): void {
  minterUntil = 0;
}

/** Höchstens so lange wartet ein Song auf den Minter; die Vorbereitung selbst läuft weiter und nützt dem nächsten Versuch. */
const MINTER_WAIT_MS = 8000;
/** Normal sind rund 200 ms. */
const MINT_MS = 2500;

function waitForMinter(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('PO-Token: Vorbereitung Zeitüberschreitung')), MINTER_WAIT_MS);
  });
  return Promise.race([ensureMinter(), timeout]).finally(() => clearTimeout(timer));
}

/**
 * Neuer PO-Token für ein Video (Content-Binding = Video-ID) bei jedem Abruf, z. B. für `&pot=` an der YTMUSIC-Stream-URL.
 * Antwortet ein älterer Minter nicht mehr (Android hat die WebView angehalten oder beendet), gleich einmal mit einer neuen WebView.
 */
export async function getPoToken(videoId: string): Promise<string> {
  const existing = Date.now() < minterUntil;
  await waitForMinter();
  const used = minterUntil;
  try {
    return await call<string>('hbMint', videoId, MINT_MS);
  } catch (e) {
    if (minterUntil === used) resetPoToken(); // sonst hat ein anderer Song schon einen neuen geholt
    if (!existing) throw e;
    await waitForMinter();
    return call<string>('hbMint', videoId, MINT_MS);
  }
}
