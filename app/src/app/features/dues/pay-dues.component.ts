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
  IonLabel,
  IonModal,
  IonNote,
  IonSegment,
  IonSegmentButton,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';
import QRCode from 'qrcode';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { RupeesPipe } from '../../shared/rupees.pipe';
import { InputMaskDirective } from '../../shared/input-mask.directive';
import { PreparedFile } from '../applications/application.model';
import { FilePrepError, prepareFile } from '../applications/file-prep';
import {
  DuesPayment,
  DuesPlan,
  FlatYear,
  OCCUPANCIES,
  ONLINE_PAY_MODES,
  Occupancy,
  RESIDENT_PAY_MODES,
  blocksSending,
  ResidentPayMode,
  duesAmount,
  lateFeeFor,
  monthDayLabel,
  monthLabel,
  ordinal,
  rateFor,
  referenceProblem,
  upiLink,
  upiNote,
} from './dues.model';
import { DuesService } from './dues.service';

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "Pay now" (UPI from the app, when set up) or "Already paid" (cash, cheque, transfer or UPI made already). */
export type PayKind = 'pay' | 'paid';

/**
 * Resident reports a maintenance payment on one screen:
 *  1. month by month or the full year (at the discounted price); a late fee
 *     per day is added after the last date the chairman or secretary set;
 *  2. only when the society has a UPI ID in Settings, "Pay now": pay the
 *     exact amount to it (QR code, or "Pay with UPI app" on a phone);
 *  3. the details: cash, cheque, bank transfer or UPI, the reference and/or
 *     a photo of the receipt or a screenshot.
 * Owner or tenant (it sets the rate) is asked here if the resident has not
 * said yet. The payment waits for the chairman or secretary; the receipt is
 * ready once they approve it. The server works out the amount itself.
 */
@Component({
  selector: 'app-pay-dues',
  imports: [
    FormsModule,
    InputMaskDirective,
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonContent,
    IonFooter,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    IonInput,
    IonNote,
    IonIcon,
    IonSpinner,
    RupeesPipe,
    TranslatePipe,
  ],
  templateUrl: './pay-dues.component.html',
  styleUrl: './pay-dues.component.scss',
})
export class PayDuesComponent {
  private readonly dues = inject(DuesService);
  private readonly i18n = inject(I18nService);

  readonly isOpen = input(false);
  readonly year = input.required<FlatYear>();
  /** Which tab opens first. */
  readonly startWith = input<PayKind>('pay');
  /** Months to start with (indexes, April = 0), e.g. the month tile the resident tapped. */
  readonly startMonths = input<number[]>([]);
  readonly closed = output<void>();
  readonly saved = output<DuesPayment>();

  readonly occupancies = OCCUPANCIES;
  readonly maxDate = today();
  readonly kind = signal<PayKind>('pay');
  /** Owner or tenant: confirmed by the committee, else the resident's choice here. */
  readonly occupancy = signal<Occupancy | ''>('');
  readonly needsOccupancy = computed(() => !this.year().occupancy.value);
  /** "Pay now" by UPI only when the society has set a UPI ID in Settings. */
  readonly online = computed(() => !!this.year().upi);
  readonly modes = computed<readonly ResidentPayMode[]>(() => (this.kind() === 'pay' ? ONLINE_PAY_MODES : RESIDENT_PAY_MODES));
  readonly plan = signal<DuesPlan>('Monthly');
  readonly selected = signal<Set<number>>(new Set());
  /** True while the 12-month grid is open; otherwise a short summary of the chosen months. */
  readonly picking = signal(false);
  /** Field to highlight after Send found something missing. */
  readonly missing = signal<'occupancy' | 'months' | 'ref' | 'date' | null>(null);
  readonly mode = signal<ResidentPayMode>('UPI');
  readonly reference = signal('');
  readonly paidOn = signal(today());
  readonly proof = signal<PreparedFile | null>(null);
  readonly preparing = signal(false);
  readonly saving = signal(false);
  readonly submitted = signal(false);
  readonly error = signal<string | null>(null);
  readonly qr = signal<string | null>(null);
  readonly copied = signal(false);

  /** Months that cannot be chosen: paid, or waiting for confirmation. */
  readonly taken = computed(() => new Set([...this.year().paid, ...this.year().waiting]));
  readonly yearlyAllowed = computed(() => this.taken().size === 0);
  readonly rate = computed(() => rateFor(this.year().amounts, this.occupancy()));
  readonly monthKeys = computed(() =>
    this.plan() === 'Yearly' ? [...this.year().months] : [...this.selected()].sort((a, b) => a - b).map((i) => this.year().months[i]),
  );
  /** Maintenance without the late fee. */
  readonly base = computed(() => duesAmount(this.year().amounts, this.occupancy(), this.plan(), this.selected().size));
  /** Late fee for the date paid (the server works it out again and fixes it in the payment). */
  readonly late = computed(() => lateFeeFor(this.year().fy, this.plan(), this.monthKeys(), this.paidOn(), this.year().rules));
  /** What to pay: maintenance + late fee. */
  readonly amount = computed(() => this.base() + this.late().total);
  /** "Pay by the 10th of each month; ₹50 a day after that." (null when there are no late fees). */
  readonly rulesHint = computed(() => {
    const r = this.year().rules;
    if (!r || (!r.monthlyLateFee && !r.yearlyLateFee)) return null;
    return { day: ordinal(r.monthlyDueDay), yearDate: monthDayLabel(r.yearlyDueDate), monthly: r.monthlyLateFee, yearly: r.yearlyLateFee };
  });
  /** Months still to pay (not paid, not waiting). */
  readonly remaining = computed(() => this.year().months.map((_, i) => i).filter((i) => !this.taken().has(i)));
  readonly saving12 = computed(() => this.rate().monthly * 12 - this.rate().yearly);
  readonly link = computed(() => {
    const upi = this.year().upi;
    const keys = this.monthKeys();
    if (!upi || !keys.length || !this.amount()) return null;
    return upiLink(upi, this.amount(), upiNote(this.year().flatNo, this.year().fy, keys, (k, p) => this.i18n.t(k, p)));
  });
  readonly refProblem = computed(() => referenceProblem(this.reference(), this.mode()));
  /** The reference field was left once, so its problem is shown under it. */
  readonly refTouched = signal(false);
  /** Message under the reference field (i18n key), or null. */
  readonly refError = computed(() => {
    const p = this.refProblem();
    if (!p) return null;
    if (p === 'utr') return 'pay.utrCheck';
    return this.submitted() || this.refTouched() ? `pay.err.ref.${p}` : null;
  });

  constructor() {
    // Fill the form each time the screen opens (only `isOpen` is watched, not what reset() reads).
    effect(() => {
      if (this.isOpen()) untracked(() => this.reset());
    });
    // Redraw the QR code whenever the amount or months change.
    effect(() => {
      const link = this.link();
      if (!link) {
        this.qr.set(null);
        return;
      }
      QRCode.toDataURL(link, { margin: 1, width: 240, errorCorrectionLevel: 'M' })
        .then((url) => {
          if (this.link() === link) this.qr.set(url);
        })
        .catch(() => this.qr.set(null));
    });
  }

  private reset(): void {
    this.kind.set(this.online() ? this.startWith() : 'paid');
    this.occupancy.set(this.year().occupancy.value);
    this.plan.set('Monthly');
    // Start with the tapped month, else the oldest month still due, so the usual case is one tap.
    const wanted = this.startMonths().filter((i) => i >= 0 && i < 12 && !this.taken().has(i));
    const first = this.year().pending.find((i) => !this.taken().has(i));
    this.selected.set(wanted.length ? new Set(wanted) : first === undefined ? new Set() : new Set([first]));
    // Months are already chosen in the usual case: show a summary, not the whole calendar again.
    this.picking.set(this.selected().size === 0);
    this.missing.set(null);
    this.mode.set('UPI');
    this.reference.set('');
    this.refTouched.set(false);
    this.paidOn.set(today());
    this.proof.set(null);
    this.error.set(null);
    this.submitted.set(false);
    this.copied.set(false);
  }

  setPlan(value: unknown): void {
    const plan: DuesPlan = value === 'Yearly' && this.yearlyAllowed() ? 'Yearly' : 'Monthly';
    this.plan.set(plan);
    // The full year needs no calendar; month by month opens it when nothing is chosen.
    this.picking.set(plan === 'Monthly' && this.selected().size === 0);
  }

  /** Chooses every month still to pay. */
  selectRemaining(): void {
    this.plan.set('Monthly');
    this.selected.set(new Set(this.remaining()));
  }

  /** "May 2026 · 12 days late" / "Full year · 5 days late". */
  lateLabel(month: string): string {
    return month === 'year' ? this.i18n.t('pay.fullYearShort') : monthLabel(month);
  }

  setKind(value: unknown): void {
    const kind: PayKind = value === 'pay' && this.online() ? 'pay' : 'paid';
    this.kind.set(kind);
    if (!this.modes().includes(this.mode())) this.mode.set('UPI');
    this.submitted.set(false);
  }

  setMode(value: ResidentPayMode): void {
    if (!this.modes().includes(value) || value === this.mode()) return;
    this.mode.set(value);
    this.refTouched.set(false);
  }

  setOccupancy(value: unknown): void {
    if (this.needsOccupancy() && (OCCUPANCIES as readonly unknown[]).includes(value)) this.occupancy.set(value as Occupancy);
  }

  /** i18n key of the reference field's label / help for the chosen mode. */
  refKey(part: 'label' | 'help'): string {
    const key = { UPI: 'utr', 'Bank transfer': 'bank', Cash: 'cash', Cheque: 'cheque' }[this.mode()];
    return `pay.ref.${key}.${part}`;
  }

  toggle(i: number): void {
    if (this.taken().has(i) || this.plan() === 'Yearly') return;
    const next = new Set(this.selected());
    if (next.has(i)) next.delete(i);
    else next.add(i);
    this.selected.set(next);
  }

  label(key: string): string {
    return monthLabel(key, true);
  }

  /** "May 2026". */
  longLabel(key: string): string {
    return monthLabel(key);
  }

  /** Up to four chosen months as chips; the rest as "+n". */
  shownKeys(): string[] {
    return this.monthKeys().slice(0, 4);
  }

  /** The next month after the chosen ones that can still be paid (for "+ Add <month>"). */
  nextMonth(): number | null {
    const sel = [...this.selected()];
    const from = sel.length ? Math.max(...sel) + 1 : 0;
    for (let i = from; i < 12; i++) {
      if (!this.taken().has(i) && !this.selected().has(i)) return i;
    }
    return null;
  }

  addNext(): void {
    const i = this.nextMonth();
    if (i !== null) this.toggle(i);
  }

  /** Closes the calendar and moves on to the payment details. */
  donePicking(): void {
    if (this.plan() === 'Monthly' && this.selected().size === 0) return;
    this.picking.set(false);
    this.scrollTo('[data-pay-step="details"]');
  }

  private scrollTo(selector: string): void {
    setTimeout(() => {
      const el = document.querySelector(`ion-modal ${selector}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
  }

  isTaken(i: number): 'paid' | 'waiting' | null {
    if (this.year().paid.includes(i)) return 'paid';
    return this.year().waiting.includes(i) ? 'waiting' : null;
  }

  async copyUpi(): Promise<void> {
    const id = this.year().upi?.id;
    if (!id) return;
    try {
      await navigator.clipboard.writeText(id);
      this.copied.set(true);
    } catch {
      this.copied.set(false);
    }
  }

  async chooseProof(event: Event): Promise<void> {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    inputEl.value = '';
    if (!file) return;
    this.preparing.set(true);
    this.error.set(null);
    try {
      this.proof.set(await prepareFile(file, ['image', 'pdf']));
    } catch (err) {
      this.error.set(this.i18n.t(err instanceof FilePrepError ? err.key : 'apply.file.unreadable'));
    } finally {
      this.preparing.set(false);
    }
  }

  /** Highlights the field Send found missing, until it is fixed. */
  isMissing(field: 'occupancy' | 'months' | 'ref' | 'date'): boolean {
    return this.submitted() && this.missing() === field && !!this.problem();
  }

  removeProof(): void {
    const p = this.proof();
    if (p?.previewUrl) URL.revokeObjectURL(p.previewUrl);
    this.proof.set(null);
  }

  /** What stops the report from being sent, as an i18n key (null = ready). */
  problem(): string | null {
    if (!this.occupancy()) return 'pay.err.occupancy';
    if (this.plan() === 'Monthly' && this.selected().size === 0) return 'pay.err.months';
    // A cheque needs its number (the photo is optional); otherwise a reference or a photo is enough.
    if (this.mode() === 'Cheque' && !this.reference().trim()) return 'pay.err.chequeNo';
    // UPI / bank transfer: a reference or a photo. Cash needs neither (the committee confirms it).
    if (this.mode() !== 'Cash' && !this.reference().trim() && !this.proof()) return 'pay.err.proof';
    const ref = this.refProblem();
    if (blocksSending(ref)) return `pay.err.ref.${ref}`;
    if (!this.paidOn() || this.paidOn() > this.maxDate) return 'pay.err.date';
    return null;
  }

  async send(): Promise<void> {
    this.submitted.set(true);
    const problem = this.problem();
    if (problem) {
      // Show the user where: open / scroll to the field that is missing.
      const field: Record<string, string> = { 'pay.err.occupancy': 'occupancy', 'pay.err.months': 'months', 'pay.err.date': 'date' };
      const key = field[problem] ?? 'ref';
      if (key === 'months') this.picking.set(true);
      this.missing.set(key as 'occupancy' | 'months' | 'ref' | 'date');
      this.scrollTo(
        { occupancy: '[data-test="pay-occupancy"]', months: '[data-pay-step="months"]', date: '[data-field="pay-date"]', ref: '[data-field="pay-reference"]' }[key]!,
      );
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    try {
      let proofFileId: string | undefined;
      const proof = this.proof();
      if (proof) {
        proofFileId = (
          await this.dues.uploadProof({ mimeType: proof.mimeType, fileName: proof.name.slice(0, 120), dataBase64: proof.dataBase64 })
        ).fileId;
      }
      const y = this.year();
      const p = await this.dues.submit({
        fy: y.fy,
        plan: this.plan(),
        months: this.plan() === 'Monthly' ? this.monthKeys().join(',') : undefined,
        mode: this.mode(),
        occupancy: this.needsOccupancy() ? (this.occupancy() as Occupancy) : undefined,
        reference: this.reference().trim().replace(/\s+/g, ' '),
        paidOn: this.paidOn(),
        proofFileId,
      });
      this.removeProof();
      this.saved.emit(p);
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    } finally {
      this.saving.set(false);
    }
  }
}
