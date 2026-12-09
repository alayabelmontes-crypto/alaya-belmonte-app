import { Injectable, computed, signal } from '@angular/core';
import en from './en.json';
import gu from './gu.json';

export const LANGUAGES = ['en', 'gu'] as const;
export type Language = (typeof LANGUAGES)[number];

type Dictionary = Record<string, string>;

const DICTIONARIES: Record<Language, Dictionary> = {
  en: en as Dictionary,
  // Gujarati: add translations to gu.json using the same keys as en.json.
  // Any missing key falls back to English.
  gu: gu as Dictionary,
};

const STORAGE_KEY = 'ab.lang';

/** Small runtime translation service so the language can change without a rebuild. */
@Injectable({ providedIn: 'root' })
export class I18nService {
  private readonly lang = signal<Language>(I18nService.initialLanguage());

  readonly language = this.lang.asReadonly();
  private readonly dict = computed(() => DICTIONARIES[this.lang()]);

  setLanguage(lang: Language): void {
    this.lang.set(lang);
    try {
      // Only the language code is stored; no personal data.
      globalThis.localStorage?.setItem(STORAGE_KEY, lang);
    } catch {
      // Storage may be unavailable (private mode); the choice then lasts for this visit only.
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }

  /** Translate a key. `{name}` placeholders are replaced from params. */
  t(key: string, params?: Record<string, string | number>): string {
    const text = this.dict()[key] ?? DICTIONARIES.en[key] ?? key;
    if (!params) {
      return text;
    }
    return text.replace(/\{(\w+)\}/g, (match, name: string) =>
      Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
    );
  }

  private static initialLanguage(): Language {
    try {
      const saved = globalThis.localStorage?.getItem(STORAGE_KEY);
      if (saved && (LANGUAGES as readonly string[]).includes(saved)) {
        return saved as Language;
      }
    } catch {
      // ignore
    }
    return 'en';
  }
}
