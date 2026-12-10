import { AfterViewInit, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  IonContent,
  IonIcon,
  IonSpinner,
  IonText,
} from '@ionic/angular/standalone';

import { environment } from '../../../environments/environment';
import { ApiRequestError } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { GoogleSignInService } from '../../core/auth/google-sign-in.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { ROLES, Role } from '../../core/models/role';
import { takeReturnUrl } from '../../core/guards/return-url';
import { SessionStore } from '../../core/session/session.store';

@Component({
  selector: 'app-login',
  imports: [
    IonContent,
    IonCard,
    IonCardHeader,
    IonCardTitle,
    IonCardContent,
    IonButton,
    IonIcon,
    IonSpinner,
    IonText,
    TranslatePipe,
  ],
  templateUrl: './login.page.html',
  styleUrl: './login.page.scss',
})
export class LoginPage implements AfterViewInit {
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly google = inject(GoogleSignInService);
  private readonly i18n = inject(I18nService);

  private readonly buttonHost = viewChild<ElementRef<HTMLElement>>('googleButton');

  readonly configured = this.google.configured;
  readonly native = this.google.native;
  readonly devPreview = environment.devPreview && !environment.production;
  readonly roles = ROLES;
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  async ngAfterViewInit(): Promise<void> {
    const host = this.buttonHost()?.nativeElement;
    if (!host || !this.configured || this.native) {
      return;
    }
    try {
      await this.google.renderButton(host, (idToken) => this.signIn(idToken));
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : this.i18n.t('login.error'));
    }
  }

  /** Android app: native Google account picker. */
  async nativeSignIn(): Promise<void> {
    this.error.set(null);
    try {
      const idToken = await this.google.nativeSignIn();
      if (idToken) {
        await this.signIn(idToken);
      }
    } catch (err) {
      this.error.set(err instanceof Error && err.message ? err.message : this.i18n.t('login.error'));
    }
  }

  private async signIn(idToken: string): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const user = await this.auth.loginWithGoogle(idToken);
      if (user.status !== 'approved') {
        await this.router.navigateByUrl('/pending');
      } else if (user.mode) {
        const next = takeReturnUrl();
        if (user.mode === 'committee' && next.startsWith('/dues?review=')) {
          // A review link from the email: straight to that payment.
          await this.router.navigateByUrl(next);
        } else {
          // Chairman / secretary: choose how to continue (committee work or their own flat).
          await this.router.navigate(['/choose-mode'], { queryParams: { next } });
        }
      } else {
        await this.router.navigateByUrl(takeReturnUrl());
      }
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('login.error'));
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * Development only: shows the shell for a role with sample (non-real) data.
   * No token is issued, so any API call fails; the server is never bypassed.
   */
  async preview(role: Role): Promise<void> {
    if (!this.devPreview) {
      return;
    }
    this.session.setUser({
      id: 'preview',
      name: 'Preview User',
      email: 'preview@example.invalid',
      mobile: '',
      flatNo: role === 'resident' ? 'A-101' : '',
      requestedFlatNo: '',
      role,
      realRole: role,
      testRole: null,
      status: 'approved',
      profileComplete: true,
    });
    await this.router.navigateByUrl('/home');
  }
}
