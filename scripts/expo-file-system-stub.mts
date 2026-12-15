// Ersatz für expo-file-system in den Selbsttests: Dateien liegen in einer Map im Speicher.
// `picker` steuert die Auswahlfenster (Import/Sicherung), `disk.free` den freien Speicher.

export const files = new Map<string, Uint8Array>();
export const disk = { free: 10 * 1024 ** 3 };
export const picker: { files: { uri: string; bytes: Uint8Array; name?: string }[]; saved: { name: string; text: string }[]; cancel: boolean } = {
  files: [],
  saved: [],
  cancel: false,
};

const join = (parent: { uri: string } | string, name?: string) => {
  const base = typeof parent === 'string' ? parent : parent.uri;
  return name ? `${base.replace(/\/$/, '')}/${name}` : base;
};

export class File {
  uri: string;
  constructor(parent: { uri: string } | string, name?: string) {
    this.uri = join(parent, name);
  }
  get name() {
    return this.uri.split('/').pop() ?? '';
  }
  get exists() {
    return files.has(this.uri);
  }
  get size() {
    return files.get(this.uri)?.length ?? 0;
  }
  create() {
    if (!files.has(this.uri)) files.set(this.uri, new Uint8Array());
  }
  delete() {
    if (!files.delete(this.uri)) throw new Error(`Datei fehlt: ${this.uri}`);
  }
  async write(content: Uint8Array | string, options?: { append?: boolean; encoding?: 'base64' }) {
    const bytes = typeof content === 'string' ? new Uint8Array(Buffer.from(content, options?.encoding ?? 'utf8')) : content;
    const old = options?.append ? (files.get(this.uri) ?? new Uint8Array()) : new Uint8Array();
    const next = new Uint8Array(old.length + bytes.length);
    next.set(old);
    next.set(bytes, old.length);
    files.set(this.uri, next);
  }
  async bytes() {
    return files.get(this.uri) ?? new Uint8Array();
  }
  async base64() {
    return Buffer.from(files.get(this.uri) ?? []).toString('base64');
  }
  static downloadFileAsync = async (url: string, dest: File) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    files.set(dest.uri, new Uint8Array(await res.arrayBuffer()));
    return dest;
  };
  static pickFileAsync = async () =>
    picker.cancel
      ? { canceled: true, result: null }
      : { canceled: false, result: picker.files.map((f) => ({
            uri: f.uri,
            size: f.bytes.length,
            bytes: async () => f.bytes,
            // Wie Android: Die Kopie bekommt den Anzeigenamen, ohne ihn scheitert das Kopieren.
            copy: async (to: Directory) => {
              if (!f.name) throw new Error('Source has no file name');
              files.set(`${to.uri}/${f.name}`, f.bytes);
            },
          })) };
}

export class Directory {
  uri: string;
  constructor(parent: { uri: string } | string, name?: string) {
    this.uri = join(parent, name);
  }
  get exists() {
    return [...files.keys()].some((k) => k.startsWith(`${this.uri}/`)) || dirs.has(this.uri);
  }
  create() {
    dirs.add(this.uri);
  }
  delete() {
    dirs.delete(this.uri);
    for (const k of [...files.keys()]) if (k.startsWith(`${this.uri}/`)) files.delete(k);
  }
  list() {
    return [...files.keys()].filter((k) => k.startsWith(`${this.uri}/`) && !k.slice(this.uri.length + 1).includes('/')).map((k) => new File(k));
  }
  static pickDirectoryAsync = async () => {
    if (picker.cancel) throw Object.assign(new Error('The file picker was cancelled by the user'), { code: 'ERR_PICKER_CANCELLED' });
    return { createFile: (name: string) => ({ write: async (text: string) => void picker.saved.push({ name, text }) }) };
  };
}
const dirs = new Set<string>();

export const Paths = {
  document: new Directory('file:///data/app/files'),
  cache: new Directory('file:///data/app/cache'),
  get availableDiskSpace() {
    return disk.free;
  },
};
