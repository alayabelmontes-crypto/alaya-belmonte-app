import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonLabel,
  IonModal,
  IonNote,
  IonSegment,
  IonSegmentButton,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTextarea,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { FlatPickerComponent } from '../../shared/flat-picker.component';
import { PAYMENT_MODES } from '../applications/application.model';
import { DuesAmounts, DuesPayment, DuesPlan, OCCUPANCIES, Occupancy, duesAmount, fyMonths, monthLabel } from './dues.model';
import { DuesService } from './dues.service';

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Committee form to record a maintenance payment for a flat: a full year
 * (all 12 months, only when nothing is paid yet) or chosen months. Months
 * already paid (or waiting for confirmation) cannot be chosen again. The
 * amount is filled from the owner or tenant rate (the flat's confirmed one
 * is picked first) and can be changed.
 */
@Component({
  selector: 'app-record-dues',
  imports: [
    ReactiveFormsModule,
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonContent,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    IonInput,
    IonSelect,
    IonSelectOption,
    IonTextarea,
    IonNote,
    IonIcon,
    IonSpinner,
    FlatPickerComponent,
    TranslatePipe,
  ],
  templateUrl: './record-dues.component.html',
  styleUrl: './record-dues.component.scss',
})
export class RecordDuesComponent {
  private readonly dues = inject(DuesService);
  private readonly i18n = inject(I18nService);
  private readonly fb = inject(FormBuilder);

  readonly isOpen = input(false);
  readonly fy = input.required<string>();
  /** Fixed flat (from a flat's page); empty lets the user pick one. */
  readonly flatNo = input('');
  readonly closed = output<void>();
  readonly saved = output<DuesPayment>();

  readonly modes = PAYMENT_MODES;
  readonly months = computed(() => fyMonths(this.fy()));
  readonly paid = signal<Set<number>>(new Set());
  readonly selected = signal<Set<number>>(new Set());
  readonly amounts = signal<DuesAmounts>({ owner: { monthly: 0, yearly: 0 }, tenant: { monthly: 0, yearly: 0 }, discountMonths: 0 });
  readonly occupancies = OCCUPANCIES;
  readonly occupancy = signal<Occupancy>('Owner');
  /** The flat's owner/tenant as confirmed by the committee ('' = not known). */
  readonly flatOccupancy = signal<Occupancy | ''>('');
  readonly waiting = signal<Set<number>>(new Set());
  readonly loadingFlat = signal(false);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly submitted = signal(false);
  readonly plan = signal<DuesPlan>('Monthly');
  readonly yearlyAllowed = computed(() => this.paid().size === 0 && this.waiting().size === 0);
  readonly allPaid = computed(() => this.paid().size === 12);

  readonly form = this.fb.nonNullable.group({
    flatNo: ['', Validators.required],
    amount: [0, [Validators.required, Validators.min(1), Validators.max(10000000)]],
    mode: ['', Validators.required],
    reference: ['', Validators.maxLength(100)],
    receivedOn: [today(), Validators.required],
    notes: ['', Validators.maxLength(500)],
  });

  readonly maxDate = today();

  constructor() {
    effect(() => {
      if (this.isOpen()) this.reset();
    });
    this.form.controls.flatNo.valueChanges.pipe(takeUntilDestroyed()).subscribe((v) => void this.loadFlat(v));
  }

  private reset(): void {
    this.form.reset({ flatNo: this.flatNo(), amount: 0, mode: '', reference: '', receivedOn: today(), notes: '' }, { emitEvent: false });
    this.plan.set('Monthly');
    this.selected.set(new Set());
    this.paid.set(new Set());
    this.waiting.set(new Set());
    this.occupancy.set('Owner');
    this.flatOccupancy.set('');
    this.error.set(null);
    this.submitted.set(false);
    if (this.flatNo()) void this.loadFlat(this.flatNo());
  }

  async loadFlat(flatNo: string): Promise<void> {
    this.selected.set(new Set());
    this.paid.set(new Set());
    this.waiting.set(new Set());
    if (!flatNo) return;
    this.loadingFlat.set(true);
    this.error.set(null);
    try {
      const y = await this.dues.flat(this.fy(), flatNo);
      if (this.form.controls.flatNo.value !== flatNo) return;
      this.paid.set(new Set(y.paid));
      this.waiting.set(new Set(y.waiting ?? []));
      this.amounts.set(y.amounts);
      this.flatOccupancy.set(y.occupancy?.value ?? '');
      this.occupancy.set(y.occupancy?.value || 'Owner');
      if ((y.paid.length || y.waiting?.length) && this.plan() === 'Yearly') this.plan.set('Monthly');
      this.fillAmount();
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    } finally {
      this.loadingFlat.set(false);
    }
  }

  setPlan(value: unknown): void {
    const plan = value === 'Yearly' ? 'Yearly' : 'Monthly';
    this.plan.set(plan);
    this.fillAmount();
  }

  setOccupancy(value: unknown): void {
    if (value === 'Owner' || value === 'Tenant') {
      this.occupancy.set(value);
      this.fillAmount();
    }
  }

  toggle(i: number): void {
    if (this.paid().has(i) || this.waiting().has(i)) return;
    const next = new Set(this.selected());
    if (next.has(i)) next.delete(i);
    else next.add(i);
    this.selected.set(next);
    this.fillAmount();
  }

  private fillAmount(): void {
    this.form.controls.amount.setValue(duesAmount(this.amounts(), this.occupancy(), this.plan(), this.selected().size));
  }

  label(key: string): string {
    return monthLabel(key, true);
  }

  monthsMissing(): boolean {
    return this.plan() === 'Monthly' && this.selected().size === 0;
  }

  async save(): Promise<void> {
    this.submitted.set(true);
    this.form.markAllAsTouched();
    if (this.form.invalid || this.monthsMissing() || (this.plan() === 'Yearly' && !this.yearlyAllowed())) return;
    const v = this.form.getRawValue();
    const months = [...this.selected()].sort((a, b) => a - b).map((i) => this.months()[i]);
    this.saving.set(true);
    this.error.set(null);
    try {
      const p = await this.dues.record({
        fy: this.fy(),
        flatNo: v.flatNo,
        plan: this.plan(),
        months: this.plan() === 'Monthly' ? months.join(',') : undefined,
        amount: Math.round(Number(v.amount)),
        mode: v.mode as (typeof PAYMENT_MODES)[number],
        reference: v.reference.trim(),
        receivedOn: v.receivedOn,
        notes: v.notes.trim(),
        occupancy: this.occupancy(),
      });
      this.saved.emit(p);
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    } finally {
      this.saving.set(false);
    }
  }
}
