import type { ILocalizationService, Language } from './interfaces';

const RTL_LANGUAGES: Language[] = ['ar'];

/** Loads translation files from i18n/<lang>.json. Missing keys show the key itself and log a warning. */
export class LocalizationService implements ILocalizationService {
  private strings: Record<string, string> = {};
  private fallback: Record<string, string> = {};
  private listeners: (() => void)[] = [];
  private lang: Language = 'en';

  constructor(private readonly fetchJson: (path: string) => Promise<Record<string, string>>) {}

  get language(): Language {
    return this.lang;
  }

  get direction(): 'ltr' | 'rtl' {
    return RTL_LANGUAGES.includes(this.lang) ? 'rtl' : 'ltr';
  }

  async init(lang: Language): Promise<void> {
    this.fallback = await this.fetchJson('i18n/en.json');
    await this.setLanguage(lang);
  }

  async setLanguage(lang: Language): Promise<void> {
    this.strings = lang === 'en' ? this.fallback : await this.fetchJson(`i18n/${lang}.json`);
    this.lang = lang;
    this.listeners.forEach((l) => l());
  }

  t(key: string, params?: Record<string, string | number>): string {
    let text = this.strings[key] ?? this.fallback[key];
    if (text == null) {
      console.warn(`Missing translation key: ${key}`);
      return key;
    }
    if (params) {
      for (const [name, value] of Object.entries(params)) text = text.split(`{${name}}`).join(String(value));
    }
    return text;
  }

  onChange(listener: () => void): void {
    this.listeners.push(listener);
  }
}
