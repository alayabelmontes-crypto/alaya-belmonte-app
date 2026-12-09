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
   * Google blocks its sign-in page inside app WebViews, so the Android APK
   * needs a native sign-in plugin (added with the APK build). Until then,
   * phones use the web app / installed PWA.
   */
  get supportedHere(): boolean {
    return !Capacitor.isNativePlatform();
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
      auto_select: false,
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
  }

  /** After sign-out, do not sign the same account in automatically. */
  disableAutoSelect(): void {
    window.google?.accounts?.id?.disableAutoSelect();
  }
}
