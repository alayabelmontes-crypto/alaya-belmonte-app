import { TestBed } from '@angular/core/testing';
import { I18nService } from './i18n.service';
import en from './en.json';

describe('I18nService', () => {
  let i18n: I18nService;

  beforeEach(() => {
    localStorage.removeItem('ab.lang');
    i18n = TestBed.inject(I18nService);
  });

  afterEach(() => localStorage.removeItem('ab.lang'));

  it('translates a key', () => {
    expect(i18n.t('nav.home')).toBe('Home');
  });

  it('fills placeholders', () => {
    expect(i18n.t('home.welcome', { name: 'Asha' })).toBe('Welcome, Asha');
  });

  it('leaves unknown placeholders alone', () => {
    expect(i18n.t('home.welcome')).toBe('Welcome, {name}');
  });

  it('returns the key when it is missing', () => {
    expect(i18n.t('missing.key')).toBe('missing.key');
  });

  it('falls back to English for missing Gujarati keys', () => {
    i18n.setLanguage('gu');
    expect(i18n.language()).toBe('gu');
    expect(i18n.t('nav.home')).toBe('Home');
  });

  it('has a role label for every role', () => {
    const dict = en as Record<string, string>;
    for (const role of ['resident', 'chairman', 'secretary', 'supervisor', 'security', 'admin']) {
      expect(dict['role.' + role]).toBeTruthy();
    }
  });
});
