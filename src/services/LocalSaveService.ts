import { type ISaveService, UnreadableSaveError } from './interfaces';

/**
 * Key-value save on browser localStorage (the web build; phones use NativeSaveService).
 * An entry that is not valid JSON is copied to `<key>.unreadable` (so the next save can't destroy
 * the only copy), then UnreadableSaveError is thrown.
 */
export class LocalSaveService implements ISaveService {
  constructor(private readonly prefix = 'bdp.', private readonly storage: Storage = localStorage) {}

  async load<T>(key: string): Promise<T | null> {
    const raw = this.storage.getItem(this.prefix + key);
    if (raw == null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      console.warn(`Corrupt save entry "${key}" kept as "${key}.unreadable"`);
      this.storage.setItem(`${this.prefix}${key}.unreadable`, raw);
      throw new UnreadableSaveError(key);
    }
  }

  async save<T>(key: string, value: T): Promise<void> {
    this.storage.setItem(this.prefix + key, JSON.stringify(value));
  }

  async remove(key: string): Promise<void> {
    this.storage.removeItem(this.prefix + key);
  }
}
