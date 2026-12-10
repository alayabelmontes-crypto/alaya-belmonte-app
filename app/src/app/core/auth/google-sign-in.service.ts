import { Injectable, NgZone, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';

import { environment } from '../../../environments/environment';

/** Minimal typing for the Google Identity Services script. */
interface GoogleIdApi {
  initialize(config: {
    client_id: string;
    callback: (response: { credential: string }) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    use_fedcm_for_prompt?: boolean;
  }): void;
  renderButton(element: HTMLElement, options: Record<string, string | number>): void;
  disableAutoSelect(): void;
  prompt(): void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdApi } };
  }
}

const GIS_SRC = 'https://accounts.google.com/gsi/client';

/** Loads Google Identity Services and renders the "Sign in with Google" button. */
@Injectable({ providedIn: 'root' })
export class GoogleSignInService {
  private readonly zone = inject(NgZone);
  private loading: Promise<void> | null = null;

  get configured(): boolean {
    return environment.googleClientId !== '' && environment.apiUrl !== '';
  }

  /**
   * Android app: Google blocks its sign-in page inside app WebViews, so the
   * app uses Android's own Google account picker (Credential Manager) through
   * a native plugin. It returns the same kind of ID token (for the web client
   * ID), so the server checks it exactly like a web sign-in.
   */
  readonly native = Capacitor.isNativePlatform();
  private nativeReady: Promise<typeof import('@capgo/capacitor-social-login').SocialLogin> | null = null;

  private nativePlugin(): Promise<typeof import('@capgo/capacitor-social-login').SocialLogin> {
    if (!this.nativeReady) {
      this.nativeReady = import('@capgo/capacitor-social-login').then(async ({ SocialLogin }) => {
        await SocialLogin.initialize({ google: { webClientId: environment.googleClientId, mode: 'online' } });
        return SocialLogin;
      });
      this.nativeReady.catch(() => (this.nativeReady = null));
    }
    return this.nativeReady;
  }

  /**
   * Android app: shows the Google account picker and returns the ID token,
   * or null when the user closed the picker.
   */
  async nativeSignIn(): Promise<string | null> {
    const plugin = await this.nativePlugin();
    try {
      const res = await plugin.login({ provider: 'google', options: {} });
      const result = res.result as { idToken?: string | null };
      if (!result.idToken) {
        throw new Error('Google did not return a sign-in token. Please try again.');
      }
      return result.idToken;
    } catch (err) {
      const text = String((err as { message?: string })?.message ?? err);
      if (/cancel/i.test(text)) {
        return null;
      }
      throw err;
    }
  }

  private load(): Promise<void> {
    if (window.google?.accounts?.id) {
      return Promise.resolve();
    }
    if (!this.loading) {
      this.loading = new Promise<void>((resolve, reject) => {
        const script = document.createElement('script');
        script.src = GIS_SRC;
        script.async = true;
        script.defer = true;
        script.onload = () => resolve();
        script.onerror = () => {
          this.loading = null;
          reject(new Error('Could not load Google sign-in. Check your internet connection.'));
        };
        document.head.appendChild(script);
      });
    }
    return this.loading;
  }

  /** Renders the button into `element`; `onIdToken` receives Google's ID token. */
  async renderButton(element: HTMLElement, onIdToken: (idToken: string) => void): Promise<void> {
    await this.load();
    const id = window.google!.accounts.id;
    id.initialize({
      client_id: environment.googleClientId,
      callback: (response) => this.zone.run(() => onIdToken(response.credential)),
      // Someone who signed in on this device before (and did not sign out) is signed in again at once.
      auto_select: true,
      cancel_on_tap_outside: true,
      use_fedcm_for_prompt: true,
    });
    id.renderButton(element, {
      type: 'standard',
      theme: 'filled_blue',
      size: 'large',
      text: 'signin_with',
      shape: 'pill',
      logo_alignment: 'left',
      width: Math.min(320, element.clientWidth || 320),
    });
    // One tap / automatic sign-in for returning users; the button stays for everyone else.
    id.prompt();
  }

  /** After sign-out, do not sign the same account in automatically. */
  disableAutoSelect(): void {
    window.google?.accounts?.id?.disableAutoSelect();
    if (this.native && this.nativeReady) {
      void this.nativeReady.then((p) => p.logout({ provider: 'google' })).catch(() => undefined);
    }
  }
}
