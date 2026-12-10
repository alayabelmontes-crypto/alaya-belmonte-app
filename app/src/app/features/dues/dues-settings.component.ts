import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonFooter,
  IonHeader,
  IonIcon,
  IonInput,
  IonModal,
  IonNote,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { RupeesPipe } from '../../shared/rupees.pipe';
import { DuesSettingsValues, fyMonths, monthDayLabel, monthLabel, ordinal } from './dues.model';
import { DuesService } from './dues.service';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS_IN = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * Maintenance settings for the chairman and secretary: the monthly rates,
 * the full-year discount, the last date to pay each month and the full year,
 * and the late fee per day after it. The admin sees them read-only here.
 * The server checks every value again and audits each change.
 */
@Component({
  selector: 'app-dues-settings',
  imports: [
    FormsModule,
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonContent,
    IonFooter,
    IonInput,
    IonSelect,
    IonSelectOption,
    IonNote,
    IonIcon,
    IonSpinner,
    RupeesPipe,
    TranslatePipe,
  ],
  template: `
    <ion-modal [isOpen]="isOpen()" (didDismiss)="closed.emit()" class="ab-modal-wide">
      <ng-template>
        <ion-header>
          <ion-toolbar>
            <ion-buttons slot="start">
              <ion-button (click)="closed.emit()">{{ 'common.cancel' | t }}</ion-button>
            </ion-buttons>
            <ion-title>{{ 'duesSet.title' | t }}</ion-title>
          </ion-toolbar>
        </ion-header>
        <ion-content class="ion-padding">
          @if (!v()) {
            @if (error()) {
              <p class="error" role="alert">{{ error() }}</p>
            } @else {
              <div class="center"><ion-spinner name="crescent"></ion-spinner></div>
            }
          } @else {
            @let s = v()!;
            <div class="grid">
              <section class="card">
                <h2><ion-icon name="cash-outline" aria-hidden="true"></ion-icon> {{ 'duesSet.rates' | t }}</h2>
                <div class="two">
                  <ion-input type="number" inputmode="numeric" fill="outline" labelPlacement="stacked" min="0"
                    [label]="'duesSet.ownerMonthly' | t" [disabled]="!canEdit()"
                    [ngModel]="s.ownerMonthly" (ngModelChange)="set('ownerMonthly', $event)" data-field="set-owner"></ion-input>
                  <ion-input type="number" inputmode="numeric" fill="outline" labelPlacement="stacked" min="0"
                    [label]="'duesSet.tenantMonthly' | t" [disabled]="!canEdit()"
                    [ngModel]="s.tenantMonthly" (ngModelChange)="set('tenantMonthly', $event)" data-field="set-tenant"></ion-input>
                </div>
                <ion-select fill="outline" labelPlacement="stacked" interface="popover" [label]="'duesSet.discount' | t" [disabled]="!canEdit()"
                  [value]="s.yearlyDiscountMonths" (ionChange)="set('yearlyDiscountMonths', $event.detail.value)" data-field="set-discount">
                  @for (n of discountOptions; track n) {
                    <ion-select-option [value]="n">{{ 'duesSet.discountN' | t: { n: n, pay: 12 - n } }}</ion-select-option>
                  }
                </ion-select>
                <ion-note class="hint">{{ 'duesSet.yearPrice' | t: { owner: (s.ownerMonthly * (12 - s.yearlyDiscountMonths) | rupees), tenant: (s.tenantMonthly * (12 - s.yearlyDiscountMonths) | rupees) } }}</ion-note>
              </section>

              <section class="card">
                <h2><ion-icon name="calendar-outline" aria-hidden="true"></ion-icon> {{ 'duesSet.monthly' | t }}</h2>
                <ion-select fill="outline" labelPlacement="stacked" interface="popover" [label]="'duesSet.monthlyDueDay' | t" [disabled]="!canEdit()"
                  [value]="s.monthlyDueDay" (ionChange)="set('monthlyDueDay', $event.detail.value)" data-field="set-due-day">
                  @for (d of days31; track d) {
                    <ion-select-option [value]="d">{{ 'duesSet.dayOfMonth' | t: { day: ordinalOf(d) } }}</ion-select-option>
                  }
                </ion-select>
                <ion-input type="number" inputmode="numeric" fill="outline" labelPlacement="stacked" min="0"
                  [label]="'duesSet.monthlyLateFee' | t" [disabled]="!canEdit()"
                  [ngModel]="s.monthlyLateFee" (ngModelChange)="set('monthlyLateFee', $event)" data-field="set-monthly-fee"></ion-input>
              </section>

              <section class="card">
                <h2><ion-icon name="ribbon-outline" aria-hidden="true"></ion-icon> {{ 'duesSet.yearly' | t }}</h2>
                <div class="two">
                  <ion-select fill="outline" labelPlacement="stacked" interface="popover" [label]="'duesSet.yearlyDueDay' | t" [disabled]="!canEdit()"
                    [value]="yearDay()" (ionChange)="setYearDate(yearMonth(), $event.detail.value)" data-field="set-year-day">
                    @for (d of yearDays(); track d) {
                      <ion-select-option [value]="d">{{ d }}</ion-select-option>
                    }
                  </ion-select>
                  <ion-select fill="outline" labelPlacement="stacked" interface="popover" [label]="'duesSet.yearlyDueMonth' | t" [disabled]="!canEdit()"
                    [value]="yearMonth()" (ionChange)="setYearDate($event.detail.value, yearDay())" data-field="set-year-month">
                    @for (m of fyMonthNumbers; track m) {
                      <ion-select-option [value]="m">{{ monthName(m) }}</ion-select-option>
                    }
                  </ion-select>
                </div>
                <ion-input type="number" inputmode="numeric" fill="outline" labelPlacement="stacked" min="0"
                  [label]="'duesSet.yearlyLateFee' | t" [disabled]="!canEdit()"
                  [ngModel]="s.yearlyLateFee" (ngModelChange)="set('yearlyLateFee', $event)" data-field="set-yearly-fee"></ion-input>
              </section>

              <section class="card">
                <h2><ion-icon name="alarm-outline" aria-hidden="true"></ion-icon> {{ 'duesSet.from' | t }}</h2>
                <ion-select fill="outline" labelPlacement="stacked" interface="popover" [label]="'duesSet.fromLabel' | t" [disabled]="!canEdit()"
                  [value]="s.lateFeeFrom" (ionChange)="set('lateFeeFrom', $event.detail.value)" data-field="set-from">
                  <ion-select-option value="">{{ 'duesSet.fromAll' | t }}</ion-select-option>
                  @for (k of fromMonths(); track k) {
                    <ion-select-option [value]="k">{{ monthText(k) }}</ion-select-option>
                  }
                </ion-select>
                <ion-note class="hint">{{ 'duesSet.fromHelp' | t }}</ion-note>
              </section>
            </div>

            <div class="preview" data-test="set-preview">
              <ion-icon name="information-circle-outline" aria-hidden="true"></ion-icon>
              <span>{{ preview() }}</span>
            </div>
          }
        </ion-content>
        @if (v() && canEdit()) {
          <ion-footer class="foot">
            <div class="foot-inner">
              @if (problem(); as key) {
                <p class="error" role="alert">{{ key | t }}</p>
              }
              @if (error()) {
                <p class="error" role="alert">{{ error() }}</p>
              }
              <ion-button expand="block" (click)="save()" [disabled]="saving() || !dirty() || !!problem()" data-test="set-save">
                @if (saving()) {
                  <ion-spinner name="crescent"></ion-spinner>
                } @else {
                  <ion-icon slot="start" name="checkmark-outline" aria-hidden="true"></ion-icon>
                  {{ 'duesSet.save' | t }}
                }
              </ion-button>
            </div>
          </ion-footer>
        }
      </ng-template>
    </ion-modal>
  `,
  styles: `
    .grid { display: grid; gap: 14px; max-width: 980px; margin: 0 auto; }
    @media (min-width: 900px) { .grid { grid-template-columns: 1fr 1fr; } }
    .card { display: flex; flex-direction: column; gap: 12px; padding: 16px; border-radius: 16px; background: #fff; box-shadow: var(--ab-shadow); }
    h2 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 1rem; font-weight: 700; ion-icon { color: var(--ion-color-secondary); font-size: 1.2rem; } }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .hint { font-size: 0.82rem; }
    .preview { display: flex; gap: 8px; max-width: 980px; margin: 16px auto 0; padding: 12px 14px; border-radius: 14px; background: rgba(var(--ion-color-primary-rgb), 0.08); font-size: 0.9rem; ion-icon { flex: none; font-size: 1.2rem; color: var(--ion-color-primary); } }
    .foot { background: #fff; box-shadow: 0 -6px 20px rgba(23, 54, 93, 0.08); }
    .foot-inner { max-width: 560px; margin: 0 auto; padding: 10px 16px calc(10px + env(safe-area-inset-bottom)); ion-button { margin: 0; --border-radius: 14px; min-height: 50px; } }
    .error { color: var(--ion-color-danger); margin: 0 0 6px; }
    .center { display: flex; justify-content: center; padding: 40px; }
  `,
})
export class DuesSettingsComponent {
  private readonly dues = inject(DuesService);
  private readonly i18n = inject(I18nService);

  readonly isOpen = input(false);
  /** The current year (to offer months for "late fees from"). */
  readonly fy = input.required<string>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  readonly discountOptions = [0, 1, 2, 3];
  readonly days31 = Array.from({ length: 31 }, (_, i) => i + 1);
  /** April .. March. */
  readonly fyMonthNumbers = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];

  private original: DuesSettingsValues | null = null;
  readonly v = signal<DuesSettingsValues | null>(null);
  readonly canEdit = signal(false);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  readonly yearMonth = computed(() => Number(this.v()?.yearlyDueDate.slice(0, 2) ?? 4));
  readonly yearDay = computed(() => Number(this.v()?.yearlyDueDate.slice(3, 5) ?? 30));
  readonly yearDays = computed(() => Array.from({ length: DAYS_IN[this.yearMonth() - 1] }, (_, i) => i + 1));
  /** Last year, this year and next year. */
  readonly fromMonths = computed(() => {
    const start = Number(this.fy().slice(0, 4));
    return [-1, 0, 1].flatMap((d) => fyMonths(`${start + d}-${String((start + d + 1) % 100).padStart(2, '0')}`));
  });

  readonly dirty = computed(() => {
    const v = this.v();
    const o = this.original;
    return !!v && !!o && (Object.keys(v) as (keyof DuesSettingsValues)[]).some((k) => v[k] !== o[k]);
  });

  /** i18n key of what is wrong (null = fine). */
  readonly problem = computed(() => {
    const v = this.v();
    if (!v) return null;
    const money = [v.ownerMonthly, v.tenantMonthly, v.monthlyLateFee, v.yearlyLateFee];
    if (money.some((n) => !Number.isInteger(n) || n < 0)) return 'duesSet.err.number';
    if (v.ownerMonthly > 1000000 || v.tenantMonthly > 1000000 || v.monthlyLateFee > 100000 || v.yearlyLateFee > 100000) return 'duesSet.err.big';
    return null;
  });

  /** One sentence of what residents will see. */
  readonly preview = computed(() => {
    const v = this.v();
    if (!v) return '';
    const t = (k: string, p?: Record<string, string | number>) => this.i18n.t(k, p);
    const month = v.monthlyLateFee
      ? t('duesSet.previewMonthly', { day: ordinal(v.monthlyDueDay), fee: v.monthlyLateFee })
      : t('duesSet.previewMonthlyFree', { day: ordinal(v.monthlyDueDay) });
    const year = v.yearlyLateFee
      ? t('duesSet.previewYearly', { date: monthDayLabel(v.yearlyDueDate), fee: v.yearlyLateFee })
      : t('duesSet.previewYearlyFree', { date: monthDayLabel(v.yearlyDueDate) });
    return `${month} ${year}`;
  });

  constructor() {
    effect(() => {
      if (this.isOpen()) untracked(() => void this.load());
    });
  }

  private async load(): Promise<void> {
    this.v.set(null);
    this.error.set(null);
    try {
      const s = await this.dues.settings();
      this.original = { ...s.values };
      this.v.set({ ...s.values });
      this.canEdit.set(s.canEdit);
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    }
  }

  set<K extends keyof DuesSettingsValues>(key: K, value: unknown): void {
    const v = this.v();
    if (!v) return;
    const next = typeof v[key] === 'number' ? (value === '' || value === null ? NaN : Number(value)) : String(value ?? '');
    this.v.set({ ...v, [key]: next });
  }

  setYearDate(month: unknown, day: unknown): void {
    const m = Number(month);
    const d = Math.min(Number(day), DAYS_IN[m - 1]);
    this.set('yearlyDueDate', `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }

  ordinalOf(n: number): string {
    return ordinal(n);
  }

  monthName(m: number): string {
    return MONTH_NAMES[m - 1];
  }

  monthText(key: string): string {
    return monthLabel(key);
  }

  async save(): Promise<void> {
    const v = this.v();
    const o = this.original;
    if (!v || !o || this.problem()) return;
    const changes: Partial<DuesSettingsValues> = {};
    for (const k of Object.keys(v) as (keyof DuesSettingsValues)[]) {
      if (v[k] !== o[k]) (changes as Record<string, unknown>)[k] = v[k];
    }
    this.saving.set(true);
    this.error.set(null);
    try {
      const s = await this.dues.updateSettings(changes);
      this.original = { ...s.values };
      this.v.set({ ...s.values });
      this.saved.emit();
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    } finally {
      this.saving.set(false);
    }
  }
}
