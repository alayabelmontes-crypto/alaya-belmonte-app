import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

const KEY = 'ab.session';
/** The signed-in user (name, role, flat) kept next to the token, so the app opens at once. */
const USER_KEY = 'ab.user';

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
      await Preferences.remove({ key: USER_KEY });
      return;
    }
    try {
      sessionStorage.removeItem(KEY);
      sessionStorage.removeItem(USER_KEY);
    } catch {
      // ignore
    }
  }

  /** The user saved with the token (JSON), or null. */
  async getUser(): Promise<string | null> {
    if (this.isNative()) {
      return (await Preferences.get({ key: USER_KEY })).value;
    }
    try {
      return sessionStorage.getItem(USER_KEY);
    } catch {
      return null;
    }
  }

  async setUser(json: string): Promise<void> {
    if (this.isNative()) {
      await Preferences.set({ key: USER_KEY, value: json });
      return;
    }
    try {
      sessionStorage.setItem(USER_KEY, json);
    } catch {
      // Storage unavailable: the app then waits for the server at start-up.
    }
  }
}
