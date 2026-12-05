import { type ISaveService, UnreadableSaveError } from './interfaces';

/** The few file operations the save needs (Capacitor Filesystem on phones; in memory in tests). */
export interface SaveFiles {
  /** File text, or null when the file does not exist. */
  read(path: string): Promise<string | null>;
  write(path: string, text: string): Promise<void>;
  /** Replaces `to` with `from`. */
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
}

/**
 * Saves on phones as files in the app's private data folder (0.27.0). The WebView's localStorage,
 * used before, can be cleared by the system under storage pressure and is written to disk lazily.
 *
 * - Each key is one JSON file. It is written to a temporary file first, then renamed over the
 *   old one, so a crash mid-write leaves the previous version intact.
 * - The first time a key is missing, it is copied from the old localStorage entry (if any).
 *   The old entry stays as a spare copy until the key is removed (Settings → reset).
 * - A file that is not valid JSON is kept as `<key>.unreadable.json` (UnreadableSaveError).
 */
export class NativeSaveService implements ISaveService {
  constructor(
    private readonly files: SaveFiles,
    private readonly legacy: Storage | null,
    private readonly legacyPrefix = 'bdp.',
    private readonly dir = 'saves',
  ) {}

  private path(key: string, suffix = '.json'): string {
    return `${this.dir}/${key}${suffix}`;
  }

  async load<T>(key: string): Promise<T | null> {
    let raw = await this.files.read(this.path(key));
    if (raw == null) {
      raw = this.legacy?.getItem(this.legacyPrefix + key) ?? null;
      if (raw == null) return null;
      // One-time copy from the old localStorage save.
      try {
        await this.writeText(key, raw);
      } catch (err) {
        console.warn(`Could not copy save "${key}" to a file`, err);
      }
    }
    try {
      return JSON.parse(raw) as T;
    } catch {
      console.warn(`Corrupt save file "${key}" kept as "${key}.unreadable"`);
      await this.files.write(this.path(key, '.unreadable.json'), raw).catch(() => {});
      throw new UnreadableSaveError(key);
    }
  }

  async save<T>(key: string, value: T): Promise<void> {
    await this.writeText(key, JSON.stringify(value));
  }

  async remove(key: string): Promise<void> {
    await this.files.remove(this.path(key));
    // Otherwise the next load would copy the old localStorage entry back.
    this.legacy?.removeItem(this.legacyPrefix + key);
  }

  private async writeText(key: string, text: string): Promise<void> {
    const tmp = this.path(key, '.tmp');
    await this.files.write(tmp, text);
    try {
      await this.files.rename(tmp, this.path(key));
    } catch {
      // Some platforms refuse to rename over an existing file: write it directly instead.
      await this.files.write(this.path(key), text);
      await this.files.remove(tmp).catch(() => {});
    }
  }
}

/** SaveFiles on Capacitor's Filesystem plugin, in the app's private data directory. */
export async function capacitorSaveFiles(): Promise<SaveFiles> {
  const { Directory, Encoding, Filesystem } = await import('@capacitor/filesystem');
  const directory = Directory.Data;
  return {
    async read(path) {
      try {
        const r = await Filesystem.readFile({ path, directory, encoding: Encoding.UTF8 });
        return typeof r.data === 'string' ? r.data : await r.data.text();
      } catch {
        return null; // missing file
      }
    },
    async write(path, data) {
      await Filesystem.writeFile({ path, data, directory, encoding: Encoding.UTF8, recursive: true });
    },
    async rename(from, to) {
      await Filesystem.rename({ from, to, directory, toDirectory: directory });
    },
    async remove(path) {
      try {
        await Filesystem.deleteFile({ path, directory });
      } catch {
        // already gone
      }
    },
  };
}
