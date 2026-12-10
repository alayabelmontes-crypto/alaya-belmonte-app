import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  AlertController,
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonSegment,
  IonSegmentButton,
  IonSpinner,
  IonTitle,
  IonToggle,
  IonToolbar,
  ToastController,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { APP_URL_PATTERN, UPI_ID_PATTERN, ApprovalRule, NUMBER_LIMITS, SettingsResponse, SettingsValues, changedSettings, istText } from './admin.model';
import { AdminService } from './admin.service';

const intRule = (key: keyof typeof NUMBER_LIMITS) => {
  const l = NUMBER_LIMITS[key]!;
  return [Validators.required, Validators.min(l.min), Validators.max(l.max), Validators.pattern(/^[0-9]+$/)];
};

/** Admin: society-wide settings (approval rule, deposit, maintenance rates, retention, emails). */
@Component({
  selector: 'app-admin-settings',
  imports: [
    ReactiveFormsModule,
    IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonButton, IonIcon,
    IonInput, IonToggle, IonSegment, IonSegmentButton, IonSpinner,
    TranslatePipe,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/admin"></ion-back-button></ion-buttons>
        <ion-title>{{ 'settings.title' | t }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <main class="page-narrow">
        @if (loading()) {
          <div class="center"><ion-spinner></ion-spinner></div>
        } @else if (loadError()) {
          <div class="center">
            <p class="error" role="alert">{{ loadError() }}</p>
            <ion-button (click)="load()">{{ 'common.retry' | t }}</ion-button>
          </div>
        } @else {
          <form [formGroup]="form" (ngSubmit)="save()" novalidate class="wrap">
            <section class="surface card">
              <h2><ion-icon name="checkmark-done-outline" aria-hidden="true"></ion-icon>{{ 'settings.approvals' | t }}</h2>
              <p class="label" id="rule-label">{{ 'settings.approvalRule' | t }}</p>
              <ion-segment formControlName="approvalRule" aria-labelledby="rule-label" data-field="set-approvalRule">
                <ion-segment-button value="ANY">{{ 'settings.rule.ANY' | t }}</ion-segment-button>
                <ion-segment-button value="BOTH">{{ 'settings.rule.BOTH' | t }}</ion-segment-button>
              </ion-segment>
              <p class="hint">{{ ('settings.ruleHelp.' + form.controls.approvalRule.value) | t }}</p>
              <ion-toggle formControlName="autoApproveResidents" justify="space-between" data-field="set-autoApproveResidents">
                {{ 'settings.autoApprove' | t }}
              </ion-toggle>
              <p class="hint">{{ 'settings.autoApproveHelp' | t }}</p>
            </section>

            <section class="surface card">
              <h2><ion-icon name="cash-outline" aria-hidden="true"></ion-icon>{{ 'settings.money' | t }}</h2>
              @for (f of moneyFields; track f.key) {
                <ion-input type="number" inputmode="numeric" [formControlName]="f.key" [attr.data-field]="'set-' + f.key"
                  [label]="f.label | t" labelPlacement="stacked" fill="outline" [helperText]="f.help | t">
                  <span slot="start" aria-hidden="true">₹</span>
                </ion-input>
                @if (showError(f.key)) {
                  <p class="error" role="alert">{{ 'settings.rangeError' | t: range(f.key) }}</p>
                }
              }
              <ion-input type="number" inputmode="numeric" formControlName="yearlyDiscountMonths" data-field="set-yearlyDiscountMonths"
                [label]="'settings.discount' | t" labelPlacement="stacked" fill="outline" [helperText]="'settings.discountHelp' | t">
              </ion-input>
              @if (showError('yearlyDiscountMonths')) {
                <p class="error" role="alert">{{ 'settings.rangeError' | t: range('yearlyDiscountMonths') }}</p>
              }
              <p class="hint" data-test="settings-year-prices">{{ 'settings.yearPrices' | t: yearPrices() }}</p>
            </section>

            <section class="surface card">
              <h2><ion-icon name="card-outline" aria-hidden="true"></ion-icon>{{ 'settings.upi' | t }}</h2>
              <p class="hint">{{ 'settings.upiIntro' | t }}</p>
              <ion-input formControlName="upiId" data-field="set-upiId" autocapitalize="off" autocomplete="off"
                [label]="'settings.upiId' | t" labelPlacement="stacked" fill="outline" placeholder="society@okaxis"
                [helperText]="'settings.upiIdHelp' | t">
              </ion-input>
              @if (showError('upiId')) {
                <p class="error" role="alert">{{ 'settings.upiIdError' | t }}</p>
              }
              <ion-input formControlName="upiName" data-field="set-upiName" maxlength="60"
                [label]="'settings.upiName' | t" labelPlacement="stacked" fill="outline" [helperText]="'settings.upiNameHelp' | t">
              </ion-input>
              @if (showError('upiName')) {
                <p class="error" role="alert">{{ 'settings.upiNameError' | t }}</p>
              }
            </section>

            <section class="surface card">
              <h2><ion-icon name="document-text-outline" aria-hidden="true"></ion-icon>{{ 'settings.documents' | t }}</h2>
              <ion-input type="number" inputmode="numeric" formControlName="photoRetentionDays" data-field="set-photoRetentionDays"
                [label]="'settings.retention' | t" labelPlacement="stacked" fill="outline" [helperText]="'settings.retentionHelp' | t">
              </ion-input>
              @if (showError('photoRetentionDays')) {
                <p class="error" role="alert">{{ 'settings.rangeError' | t: range('photoRetentionDays') }}</p>
              }
              <p class="label" id="mb-label">{{ 'settings.maxUpload' | t }}</p>
              <ion-segment formControlName="maxUploadMb" aria-labelledby="mb-label" data-field="set-maxUploadMb">
                <ion-segment-button [value]="1">1 MB</ion-segment-button>
                <ion-segment-button [value]="2">2 MB</ion-segment-button>
              </ion-segment>
              <p class="hint">{{ 'settings.maxUploadHelp' | t }}</p>
            </section>

            <section class="surface card">
              <h2><ion-icon name="mail-outline" aria-hidden="true"></ion-icon>{{ 'settings.emails' | t }}</h2>
              <ion-toggle formControlName="detailedEmails" justify="space-between" data-field="set-detailedEmails">
                {{ 'settings.detailedEmails' | t }}
              </ion-toggle>
              <p class="hint">{{ 'settings.detailedEmailsHelp' | t }}</p>
              <ion-input type="url" inputmode="url" formControlName="appUrl" data-field="set-appUrl"
                [label]="'settings.appUrl' | t" labelPlacement="stacked" fill="outline"
                [placeholder]="defaultAppUrl()" [helperText]="'settings.appUrlHelp' | t">
              </ion-input>
              @if (showError('appUrl')) {
                <p class="error" role="alert">{{ 'settings.appUrlError' | t }}</p>
              }
            </section>

            @if (lastChange(); as when) {
              <p class="hint">{{ 'settings.lastChanged' | t: { time: when } }}</p>
            }
            @if (saveError()) {
              <p class="error" role="alert">{{ saveError() }}</p>
            }
            <div class="actions">
              <ion-button fill="outline" (click)="reset()" [disabled]="saving() || !dirty()" data-test="settings-reset">
                {{ 'settings.undo' | t }}
              </ion-button>
              <ion-button type="submit" [disabled]="saving() || !dirty()" data-test="settings-save">
                @if (saving()) { <ion-spinner name="crescent" slot="start"></ion-spinner> }
                {{ 'common.save' | t }}
              </ion-button>
            </div>
          </form>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .wrap { display: flex; flex-direction: column; gap: 14px; }
    .card { padding: 18px; display: flex; flex-direction: column; gap: 6px; }
    h2 { display: flex; align-items: center; gap: 8px; margin: 0 0 6px; font-size: 1.1rem; color: var(--ion-color-primary); }
    .label { margin: 8px 0 2px; font-weight: 600; font-size: 0.95rem; }
    .hint { font-size: 0.85rem; color: var(--ion-color-medium-shade); margin: 0 0 8px; }
    ion-input { margin-top: 8px; }
    .error { color: var(--ion-color-danger); margin: 0; font-size: 0.9rem; }
    .actions { display: flex; gap: 10px; justify-content: flex-end; position: sticky; bottom: 0; padding: 8px 0; background: var(--ion-background-color, #fff); }
    .center { display: flex; flex-direction: column; align-items: center; padding: 40px 0; }
  `,
})
export class AdminSettingsPage implements OnInit {
  private readonly admin = inject(AdminService);
  private readonly i18n = inject(I18nService);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  private readonly fb = inject(FormBuilder);

  readonly moneyFields: { key: 'liftDeposit' | 'ownerMonthly' | 'tenantMonthly'; label: string; help: string }[] = [
    { key: 'liftDeposit', label: 'settings.liftDeposit', help: 'settings.liftDepositHelp' },
    { key: 'ownerMonthly', label: 'settings.ownerMonthly', help: 'settings.ownerMonthlyHelp' },
    { key: 'tenantMonthly', label: 'settings.tenantMonthly', help: 'settings.tenantMonthlyHelp' },
  ];

  readonly form = this.fb.nonNullable.group({
    approvalRule: ['ANY' as ApprovalRule, Validators.required],
    autoApproveResidents: [true],
    liftDeposit: [0, intRule('liftDeposit')],
    ownerMonthly: [3000, intRule('ownerMonthly')],
    tenantMonthly: [3500, intRule('tenantMonthly')],
    yearlyDiscountMonths: [1, intRule('yearlyDiscountMonths')],
    upiId: ['', [Validators.maxLength(100), Validators.pattern(UPI_ID_PATTERN)]],
    upiName: ['', [Validators.maxLength(60), Validators.pattern(/^[^<>]*$/)]],
    photoRetentionDays: [365, intRule('photoRetentionDays')],
    maxUploadMb: [2, intRule('maxUploadMb')],
    detailedEmails: [true],
    appUrl: ['', [Validators.maxLength(200), Validators.pattern(APP_URL_PATTERN)]],
  });

  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);
  readonly submitted = signal(false);
  readonly defaultAppUrl = signal('');
  readonly lastChange = signal('');
  readonly dirty = signal(false);
  /** Full-year prices shown under the rates, from the values being edited. */
  readonly yearPrices = signal<Record<string, string | number>>({ owner: '', tenant: '', months: 11 });
  private saved: SettingsValues | null = null;

  constructor() {
    this.form.valueChanges.subscribe(() => {
      this.dirty.set(this.changes() !== null);
      this.updateYearPrices();
    });
    this.updateYearPrices();
  }

  private updateYearPrices(): void {
    const v = this.form.getRawValue();
    const months = 12 - Math.min(11, Math.max(0, Math.round(Number(v.yearlyDiscountMonths)) || 0));
    const rs = (n: number) => '₹' + (Math.max(0, Math.round(Number(n)) || 0) * months).toLocaleString('en-IN');
    this.yearPrices.set({ owner: rs(v.ownerMonthly), tenant: rs(v.tenantMonthly), months });
  }

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(null);
    try {
      this.apply(await this.admin.settings());
    } catch (err) {
      this.loadError.set(err instanceof ApiRequestError ? err.message : this.i18n.t('settings.loadError'));
    } finally {
      this.loading.set(false);
    }
  }

  private apply(r: SettingsResponse): void {
    this.saved = r.values;
    this.defaultAppUrl.set(r.defaultAppUrl);
    const times = Object.values(r.updatedAt || {}).filter(Boolean).sort();
    this.lastChange.set(times.length ? istText(times[times.length - 1]) : '');
    this.form.reset(r.values);
    this.submitted.set(false);
    this.dirty.set(false);
  }

  /** The changed values, or null when nothing changed. */
  private changes(): Partial<SettingsValues> | null {
    if (!this.saved) return null;
    const c = changedSettings(this.saved, this.form.getRawValue());
    return Object.keys(c).length ? c : null;
  }

  showError(key: keyof SettingsValues): boolean {
    const c = this.form.controls[key];
    return c.invalid && (c.touched || this.submitted());
  }

  range(key: keyof typeof NUMBER_LIMITS): Record<string, number> {
    const l = NUMBER_LIMITS[key]!;
    return { min: l.min, max: l.max };
  }

  reset(): void {
    if (this.saved) this.form.reset(this.saved);
    this.submitted.set(false);
    this.saveError.set(null);
  }

  async save(): Promise<void> {
    this.submitted.set(true);
    this.saveError.set(null);
    if (this.form.invalid) return;
    const changes = this.changes();
    if (!changes || !this.saved) return;

    if (changes.photoRetentionDays !== undefined && changes.photoRetentionDays < this.saved.photoRetentionDays) {
      const alert = await this.alerts.create({
        header: this.i18n.t('settings.retentionConfirmTitle'),
        message: this.i18n.t('settings.retentionConfirm', { days: changes.photoRetentionDays }),
        buttons: [
          { text: this.i18n.t('common.cancel'), role: 'cancel' },
          { text: this.i18n.t('common.save'), role: 'confirm' },
        ],
      });
      await alert.present();
      if ((await alert.onDidDismiss()).role !== 'confirm') return;
    }

    this.saving.set(true);
    try {
      this.apply(await this.admin.saveSettings(changes));
      const toast = await this.toasts.create({ message: this.i18n.t('common.saved'), duration: 2000, color: 'success' });
      await toast.present();
    } catch (err) {
      this.saveError.set(err instanceof ApiRequestError ? err.message : this.i18n.t('settings.saveError'));
    } finally {
      this.saving.set(false);
    }
  }
}
