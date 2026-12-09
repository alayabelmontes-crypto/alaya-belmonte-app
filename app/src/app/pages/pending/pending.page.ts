import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonList,
  IonNote,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { SessionStore } from '../../core/session/session.store';

/** Same rules as the server (validate.gs). */
export const NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M} .'\-]{1,79}$/u;
export const MOBILE_PATTERN = /^[6-9][0-9]{9}$/;
export const FLAT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 \-\/]{0,11}$/;

@Component({
  selector: 'app-pending',
  imports: [
    ReactiveFormsModule,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonButton,
    IonIcon,
    IonCard,
    IonCardContent,
    IonList,
    IonItem,
    IonInput,
    IonNote,
    TranslatePipe,
  ],
  templateUrl: './pending.page.html',
  styleUrl: './pending.page.scss',
})
export class PendingPage {
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(I18nService);
  private readonly fb = inject(FormBuilder);

  readonly user = this.session.user;
  readonly blocked = computed(() => this.user()?.status === 'blocked');
  readonly showForm = computed(() => this.user()?.status === 'pending' && !this.user()?.profileComplete);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    name: [this.session.user()?.name ?? '', [Validators.required, Validators.pattern(NAME_PATTERN)]],
    mobile: ['', [Validators.required, Validators.pattern(MOBILE_PATTERN)]],
    flatNo: ['', [Validators.required, Validators.pattern(FLAT_PATTERN)]],
  });

  async submit(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.registerProfile(this.form.getRawValue());
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    } finally {
      this.busy.set(false);
    }
  }

  async checkAgain(): Promise<void> {
    this.error.set(null);
    try {
      const user = await this.auth.refreshMe();
      if (user.status === 'approved') {
        await this.router.navigateByUrl('/home');
      }
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    }
  }

  async signOut(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/login');
  }
}
