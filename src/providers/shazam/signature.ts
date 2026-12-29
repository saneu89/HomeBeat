/**
 * Fingerabdruck im Format des Shazam-Dienstes (reine Logik, ohne Netz und ohne React Native).
 * Selbst geschrieben nach der Beschreibung des Formats; kein Code aus SongRec (GPL) oder shazamio übernommen.
 *
 * Ablauf: Ton auf 16 kHz mono bringen → alle 128 Samples ein Spektrum über die letzten 2048 (Hann-Fenster)
 * → Spitzen suchen, die in Frequenz und Zeit über ihre Nachbarn ragen → nach vier Frequenzbändern binär verpacken.
 * Gerechnet wird beim Eintreffen der Daten, damit nach dem Ende der Aufnahme nichts mehr ruckelt.
 */

export const SAMPLE_RATE = 16000;
const FFT_SIZE = 2048;
const HOP = 128;
const BINS = FFT_SIZE / 2 + 1;
const HISTORY = 256;
/** Kleinster Wert eines Spektrums und Schwelle für eine Spitze. */
const FLOOR = 1e-10;
const MIN_PEAK = 1 / 64;

/** Hann-Fenster der Länge 2050 ohne die beiden Nullen an den Enden. */
const WINDOW = Float32Array.from({ length: FFT_SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 1)) / (FFT_SIZE + 1)));

const BIT_REVERSE = (() => {
  const out = new Uint16Array(FFT_SIZE);
  for (let i = 0, bits = Math.log2(FFT_SIZE); i < FFT_SIZE; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    out[i] = r;
  }
  return out;
})();
const COS = Float64Array.from({ length: FFT_SIZE / 2 }, (_, i) => Math.cos((-2 * Math.PI * i) / FFT_SIZE));
const SIN = Float64Array.from({ length: FFT_SIZE / 2 }, (_, i) => Math.sin((-2 * Math.PI * i) / FFT_SIZE));

/** Betragsquadrat des Spektrums (Bins 0…1024) einer reellen Folge der Länge 2048, geteilt durch 2^17. */
function powerSpectrum(input: Float32Array, re: Float64Array, im: Float64Array, out: Float32Array): void {
  for (let i = 0; i < FFT_SIZE; i++) {
    re[BIT_REVERSE[i]] = input[i];
    im[i] = 0;
  }
  for (let size = 2; size <= FFT_SIZE; size *= 2) {
    const half = size / 2;
    const step = FFT_SIZE / size;
    for (let start = 0; start < FFT_SIZE; start += size) {
      for (let k = 0; k < half; k++) {
        const a = start + k;
        const b = a + half;
        const c = COS[k * step];
        const s = SIN[k * step];
        const tr = re[b] * c - im[b] * s;
        const ti = re[b] * s + im[b] * c;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
  for (let i = 0; i < BINS; i++) out[i] = Math.max((re[i] * re[i] + im[i] * im[i]) / (1 << 17), FLOOR);
}

export interface Peak {
  /** Nummer des Spektrums (128 Samples = 8 ms je Schritt). */
  pass: number;
  magnitude: number;
  /** Frequenz in 1/64 Bin. */
  bin: number;
}

/** Band 0…3 nach Frequenz, sonst -1. */
function bandOf(hz: number): number {
  if (hz >= 250 && hz < 520) return 0;
  if (hz >= 520 && hz < 1450) return 1;
  if (hz >= 1450 && hz < 3500) return 2;
  if (hz >= 3500 && hz <= 5500) return 3;
  return -1;
}

const magnitudeOf = (v: number) => Math.log(Math.max(MIN_PEAK, v)) * 1477.3 + 6144;
const FREQUENCY_NEIGHBORS = [-10, -7, -4, -3, 1, 2, 5, 8];
/** Ältere geglättete Spektren relativ zum nächsten Schreibplatz (Ring mit 256 Plätzen). */
const TIME_NEIGHBORS = [-53, -45, 165, 172, 179, 186, 193, 200, 214, 221, 228, 235, 242, 249];

/**
 * Sammelt 16-kHz-Samples (beliebig große Stücke) und rechnet daraus laufend die Spitzen.
 * `signature()` darf jederzeit aufgerufen werden, auch mehrmals (frühe Abfrage, dann mit mehr Ton).
 */
export class SignatureGenerator {
  private readonly ring = new Float32Array(FFT_SIZE);
  private ringPos = 0;
  private readonly pending = new Float32Array(HOP);
  private pendingCount = 0;
  private readonly windowed = new Float32Array(FFT_SIZE);
  private readonly re = new Float64Array(FFT_SIZE);
  private readonly im = new Float64Array(FFT_SIZE);
  private readonly spectra = Array.from({ length: HISTORY }, () => new Float32Array(BINS));
  private readonly spread = Array.from({ length: HISTORY }, () => new Float32Array(BINS));
  private spectraPos = 0;
  private spreadPos = 0;
  private spreadDone = 0;
  readonly bands: Peak[][] = [[], [], [], []];
  sampleCount = 0;

  /** Samples zwischen -32768 und 32767 (wie 16-Bit-PCM). */
  add(samples: ArrayLike<number>): void {
    for (let i = 0; i < samples.length; i++) {
      this.pending[this.pendingCount++] = samples[i];
      if (this.pendingCount === HOP) {
        this.pendingCount = 0;
        this.step();
      }
    }
    this.sampleCount += samples.length;
  }

  private step(): void {
    this.ring.set(this.pending, this.ringPos);
    this.ringPos = (this.ringPos + HOP) % FFT_SIZE;
    for (let i = 0; i < FFT_SIZE; i++) this.windowed[i] = this.ring[(i + this.ringPos) % FFT_SIZE] * WINDOW[i];
    powerSpectrum(this.windowed, this.re, this.im, this.spectra[this.spectraPos]);
    this.spectraPos = (this.spectraPos + 1) % HISTORY;
    this.spreadPeaks();
    if (this.spreadDone >= 46) this.findPeaks();
  }

  private at<T>(list: T[], pos: number): T {
    return list[(((pos % HISTORY) + HISTORY) % HISTORY)];
  }

  /** Glättet das neueste Spektrum über benachbarte Bins und trägt es in drei ältere ein. */
  private spreadPeaks(): void {
    const latest = this.at(this.spectra, this.spectraPos - 1);
    const target = this.spread[this.spreadPos];
    target.set(latest);
    for (let i = 0; i < BINS - 2; i++) target[i] = Math.max(target[i], target[i + 1], target[i + 2]);
    for (const back of [1, 3, 6]) {
      const older = this.at(this.spread, this.spreadPos - back);
      for (let i = 0; i < BINS; i++) if (target[i] > older[i]) older[i] = target[i];
    }
    this.spreadPos = (this.spreadPos + 1) % HISTORY;
    this.spreadDone++;
  }

  /** Prüft das Spektrum von vor 46 Schritten: Dann sind auch seine späteren Nachbarn bekannt. */
  private findPeaks(): void {
    const spectrum = this.at(this.spectra, this.spectraPos - 46);
    const around = this.at(this.spread, this.spreadPos - 49);
    for (let bin = 10; bin <= 1014; bin++) {
      const value = spectrum[bin];
      if (value < MIN_PEAK || value < around[bin - 1]) continue;
      let neighbor = 0;
      for (const offset of FREQUENCY_NEIGHBORS) neighbor = Math.max(neighbor, around[bin + offset]);
      if (value <= neighbor) continue;
      for (const offset of TIME_NEIGHBORS) neighbor = Math.max(neighbor, this.at(this.spread, this.spreadPos + offset)[bin - 1]);
      if (value <= neighbor) continue;

      const magnitude = magnitudeOf(value);
      const before = magnitudeOf(spectrum[bin - 1]);
      const after = magnitudeOf(spectrum[bin + 1]);
      const curvature = magnitude * 2 - before - after;
      if (curvature <= 0) continue;
      const corrected = bin * 64 + Math.trunc(((after - before) * 32) / curvature);
      const band = bandOf((corrected * SAMPLE_RATE) / 2 / 1024 / 64);
      if (band < 0) continue;
      this.bands[band].push({ pass: this.spreadDone - 46, magnitude: Math.trunc(magnitude), bin: corrected });
    }
  }

  /** Dauer des bisher Gesammelten in Millisekunden. */
  get durationMs(): number {
    return Math.round((this.sampleCount * 1000) / SAMPLE_RATE);
  }

  signature(): Uint8Array {
    return encodeSignature(this.bands, this.sampleCount);
  }
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Kennzahl der Abtastrate im Kopf (16 kHz = 3). */
const SAMPLE_RATE_ID = 3;
const HEADER_SIZE = 48;

/** Kopf (48 Bytes), Kennung 0x40000000 mit Länge, dann je Band Kennung, Länge und Spitzen (auf 4 Bytes aufgefüllt). */
export function encodeSignature(bands: Peak[][], sampleCount: number): Uint8Array {
  const parts: Uint8Array[] = [];
  bands.forEach((peaks, band) => {
    if (peaks.length === 0) return;
    const bytes: number[] = [];
    const u16 = (v: number) => bytes.push(v & 0xff, (v >>> 8) & 0xff);
    let pass = 0;
    for (const peak of peaks) {
      if (peak.pass - pass >= 255) {
        bytes.push(0xff, peak.pass & 0xff, (peak.pass >>> 8) & 0xff, (peak.pass >>> 16) & 0xff, (peak.pass >>> 24) & 0xff);
        pass = peak.pass;
      }
      bytes.push(peak.pass - pass);
      u16(peak.magnitude);
      u16(peak.bin);
      pass = peak.pass;
    }
    const padded = new Uint8Array(8 + Math.ceil(bytes.length / 4) * 4);
    const view = new DataView(padded.buffer);
    view.setUint32(0, 0x60030040 + band, true);
    view.setUint32(4, bytes.length, true);
    padded.set(bytes, 8);
    parts.push(padded);
  });

  const total = HEADER_SIZE + 8 + parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0xcafe2580, true);
  view.setUint32(8, total - HEADER_SIZE, true);
  view.setUint32(12, 0x94119c00, true);
  view.setUint32(28, SAMPLE_RATE_ID << 27, true);
  view.setUint32(40, Math.trunc(sampleCount + SAMPLE_RATE * 0.24), true);
  view.setUint32(44, (15 << 19) + 0x40000, true);
  view.setUint32(48, 0x40000000, true);
  view.setUint32(52, total - HEADER_SIZE, true);
  let offset = HEADER_SIZE + 8;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  view.setUint32(4, crc32(out.subarray(8)), true);
  return out;
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/**
 * Bringt Mikrofon-Ton (beliebige Rate, Werte −1…1 oder 16 Bit) auf 16 kHz: Tiefpass bei 7 kHz, dann linear
 * zwischen den Samples gelesen. Behält das Ende jedes Stücks, damit die Übergänge stimmen.
 */
export class Resampler {
  private readonly taps: Float32Array;
  private history: Float32Array;
  private position = 0;
  private carry: number | undefined;
  private readonly ratio: number;

  constructor(rate: number) {
    this.ratio = rate / SAMPLE_RATE;
    const count = rate === SAMPLE_RATE ? 1 : 63;
    const cutoff = 7000 / rate;
    const middle = (count - 1) / 2;
    const taps = Float32Array.from({ length: count }, (_, i) => {
      const x = i - middle;
      const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
      return sinc * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / Math.max(1, count - 1)));
    });
    const sum = taps.reduce((a, b) => a + b, 0);
    this.taps = taps.map((t) => t / sum);
    this.history = new Float32Array(count - 1);
  }

  /** `scale` = Faktor auf 16-Bit-Werte (32767 bei float32, 1 bei int16). */
  process(input: ArrayLike<number>, scale: number): Float32Array {
    const n = this.taps.length;
    const joined = new Float32Array(this.history.length + input.length);
    joined.set(this.history);
    for (let i = 0; i < input.length; i++) joined[this.history.length + i] = input[i] * scale;
    const filtered = new Float32Array(Math.max(0, joined.length - n + 1));
    for (let i = 0; i < filtered.length; i++) {
      let acc = 0;
      for (let k = 0; k < n; k++) acc += joined[i + k] * this.taps[k];
      filtered[i] = acc;
    }
    this.history = joined.slice(joined.length - (n - 1));
    // Das letzte Sample des vorigen Stücks steht vorn, damit zwischen den Stücken gelesen werden kann.
    let samples = filtered;
    if (this.carry !== undefined) {
      samples = new Float32Array(filtered.length + 1);
      samples[0] = this.carry;
      samples.set(filtered, 1);
    }
    if (samples.length === 0) return samples;
    const out: number[] = [];
    while (this.position + 1 < samples.length) {
      const i = Math.floor(this.position);
      const frac = this.position - i;
      out.push(Math.max(-32768, Math.min(32767, samples[i] * (1 - frac) + samples[i + 1] * frac)));
      this.position += this.ratio;
    }
    this.position -= samples.length - 1;
    this.carry = samples[samples.length - 1];
    return Float32Array.from(out);
  }
}
