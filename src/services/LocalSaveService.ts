import type { ISaveService } from './interfaces';

/** Key-value save on browser localStorage. On device, Capacitor's WebView keeps it between launches. */
export class LocalSaveService implements ISaveService {
  constructor(private readonly prefix = 'bdp.', private readonly storage: Storage = localStorage) {}

  async load<T>(key: string): Promise<T | null> {
    const raw = this.storage.getItem(this.prefix + key);
    if (raw == null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      console.warn(`Corrupt save entry "${key}" ignored`);
      return null;
    }
  }

  async save<T>(key: string, value: T): Promise<void> {
    this.storage.setItem(this.prefix + key, JSON.stringify(value));
  }

  async remove(key: string): Promise<void> {
    this.storage.removeItem(this.prefix + key);
  }
}
