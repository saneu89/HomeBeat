import { requireOptionalNativeModule, type EventSubscription } from 'expo';

/**
 * Mikrofon über den PCM-Stream von expo-audio (ab APK 0.7.0). Absichtlich ohne `import 'expo-audio'`:
 * Das Paket bricht beim Laden ab, wenn sein nativer Teil fehlt (ältere APK) – dann ist `microphone` null
 * und die Songerkennung ausgeblendet. Der Ton bleibt im Speicher und wird nirgends abgelegt.
 */
interface Permission {
  granted: boolean;
  canAskAgain: boolean;
}

export interface StreamBuffer {
  data: ArrayBuffer;
  sampleRate: number;
  channels: number;
}

interface NativeStream {
  addListener(event: 'audioStreamBuffer', listener: (buffer: StreamBuffer) => void): EventSubscription;
  start(): Promise<void>;
  stop(): void;
  release(): void;
}

interface NativeAudio {
  AudioStream: new (options: { sampleRate: number; channels: number; encoding: 'int16' | 'float32' }) => NativeStream;
  getRecordingPermissionsAsync(): Promise<Permission>;
  requestRecordingPermissionsAsync(): Promise<Permission>;
  setAudioModeAsync(mode: { allowsRecording?: boolean }): Promise<void>;
}

const native = requireOptionalNativeModule<NativeAudio>('ExpoAudio');
export const microphone = native?.AudioStream ? native : null;

export type MicrophoneAccess = 'granted' | 'ask' | 'denied';

/** Ohne Rückfrage: Darf HomeBeat zuhören, und darf es noch fragen? */
export async function microphoneAccess(): Promise<MicrophoneAccess> {
  if (!microphone) return 'denied';
  const p = await microphone.getRecordingPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'denied';
}

export async function requestMicrophone(): Promise<boolean> {
  return !!microphone && (await microphone.requestRecordingPermissionsAsync()).granted;
}

/** Startet die Aufnahme (16 Bit mono, 16 kHz erbeten); die Rückgabe beendet sie. */
export async function startRecording(onBuffer: (samples: Int16Array, sampleRate: number) => void): Promise<() => void> {
  if (!microphone) throw new Error('Kein Mikrofon-Zugriff in dieser App-Version');
  // iOS: Aufnahme braucht die passende Audio-Sitzung; Android ignoriert den Wert.
  await microphone.setAudioModeAsync({ allowsRecording: true }).catch(() => undefined);
  const stream = new microphone.AudioStream({ sampleRate: 16000, channels: 1, encoding: 'int16' });
  const subscription = stream.addListener('audioStreamBuffer', ({ data, sampleRate, channels }) => {
    const pcm = new Int16Array(data);
    if (channels <= 1) return onBuffer(pcm, sampleRate);
    const mono = new Int16Array(Math.floor(pcm.length / channels));
    for (let i = 0; i < mono.length; i++) {
      let sum = 0;
      for (let c = 0; c < channels; c++) sum += pcm[i * channels + c];
      mono[i] = sum / channels;
    }
    onBuffer(mono, sampleRate);
  });
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    subscription.remove();
    try {
      stream.stop();
    } finally {
      stream.release();
      void microphone.setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    }
  };
  try {
    await stream.start();
  } catch (e) {
    stop();
    throw e;
  }
  return stop;
}
