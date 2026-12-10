import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import {
  IonButton,
  IonContent,
  IonIcon,
  IonInput,
  IonLabel,
  IonNote,
  IonSegment,
  IonSegmentButton,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { takeReturnUrl } from '../../core/guards/return-url';
import { SessionStore } from '../../core/session/session.store';
import { NAME_PATTERN, flatValidator, mobileValidator, normaliseMobile } from '../../core/society/formats';
import { FlatPickerComponent } from '../../shared/flat-picker.component';
import { InputMaskDirective } from '../../shared/input-mask.directive';

@Component({
  selector: 'app-pending',
  imports: [
    InputMaskDirective,
    ReactiveFormsModule,
    IonContent,
    IonButton,
    IonIcon,
    IonInput,
    IonNote,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    FlatPickerComponent,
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
    mobile: ['', [Validators.required, mobileValidator]],
    flatNo: ['', [Validators.required, flatValidator]],
    /** Owner or tenant: the committee confirms it; it sets the maintenance rate. */
    occupancy: ['', Validators.required],
  });

  setOccupancy(value: unknown): void {
    if (value === 'Owner' || value === 'Tenant') {
      this.form.controls.occupancy.setValue(value);
      this.form.controls.occupancy.markAsTouched();
    }
  }

  showError(control: 'name' | 'mobile' | 'flatNo' | 'occupancy'): boolean {
    const c = this.form.controls[control];
    return c.invalid && (c.touched || this.submitted());
  }

  readonly submitted = signal(false);

  async submit(): Promise<void> {
    this.submitted.set(true);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const v = this.form.getRawValue();
      const user = await this.auth.registerProfile({
        name: v.name.trim(),
        mobile: normaliseMobile(v.mobile),
        flatNo: v.flatNo,
        occupancy: v.occupancy as 'Owner' | 'Tenant',
      });
      if (user.status === 'approved') {
        await this.router.navigateByUrl(takeReturnUrl(), { replaceUrl: true });
      }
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
        await this.router.navigateByUrl(takeReturnUrl());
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
