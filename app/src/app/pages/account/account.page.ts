import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { BUILD_INFO } from '../../../environments/build-info';
import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonNote,
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { GoogleSignInService } from '../../core/auth/google-sign-in.service';
import { I18nService, LANGUAGES, Language } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { ROLES, Role } from '../../core/models/role';
import { SessionStore } from '../../core/session/session.store';

@Component({
  selector: 'app-account',
  imports: [
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonList,
    IonItem,
    IonLabel,
    IonNote,
    IonSelect,
    IonSelectOption,
    IonButton,
    IonIcon,
    TranslatePipe,
  ],
  templateUrl: './account.page.html',
})
export class AccountPage {
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly i18n = inject(I18nService);
  private readonly auth = inject(AuthService);
  private readonly google = inject(GoogleSignInService);

  readonly user = this.session.user;
  /** Which build is running: shown at the bottom, to check an update arrived. */
  readonly build = BUILD_INFO;
  readonly builtAt = () =>
    new Date(this.build.builtAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  readonly language = this.i18n.language;
  readonly languages = LANGUAGES;
  readonly roles = ROLES;
  readonly isRealAdmin = computed(() => this.session.realRole() === 'admin');
  readonly error = signal<string | null>(null);
  readonly switching = signal(false);

  /** Chairman / secretary: switch between committee work and their own flat. */
  async switchMode(): Promise<void> {
    const u = this.user();
    if (!u?.mode) return;
    this.error.set(null);
    this.switching.set(true);
    try {
      await this.auth.switchMode(u.mode === 'resident' ? 'committee' : 'resident');
      await this.router.navigateByUrl('/home');
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    } finally {
      this.switching.set(false);
    }
  }

  setLanguage(lang: Language): void {
    this.i18n.setLanguage(lang);
  }

  async setTestRole(role: Role): Promise<void> {
    if (role === this.user()?.role) {
      return;
    }
    this.error.set(null);
    try {
      await this.auth.switchTestRole(role);
      await this.router.navigateByUrl('/home');
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    }
  }

  async signOut(): Promise<void> {
    await this.auth.logout();
    this.google.disableAutoSelect();
    await this.router.navigateByUrl('/login');
  }
}
