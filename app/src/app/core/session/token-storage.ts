import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

const KEY = 'ab.session';

/**
 * Where the session token is kept between page loads.
 * - Android app: Capacitor Preferences (app-private storage).
 * - Web/PWA: sessionStorage, which is cleared when the tab is closed.
 * Never localStorage.
 */
@Injectable({ providedIn: 'root' })
export class TokenStorage {
  /** Overridable in tests. */
  isNative = () => Capacitor.isNativePlatform();

  async get(): Promise<string | null> {
    if (this.isNative()) {
      return (await Preferences.get({ key: KEY })).value;
    }
    try {
      return sessionStorage.getItem(KEY);
    } catch {
      return null;
    }
  }

  async set(token: string): Promise<void> {
    if (this.isNative()) {
      await Preferences.set({ key: KEY, value: token });
      return;
    }
    try {
      sessionStorage.setItem(KEY, token);
    } catch {
      // Storage unavailable: the session then lasts until the page is reloaded.
    }
  }

  async clear(): Promise<void> {
    if (this.isNative()) {
      await Preferences.remove({ key: KEY });
      return;
    }
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      // ignore
    }
  }
}
