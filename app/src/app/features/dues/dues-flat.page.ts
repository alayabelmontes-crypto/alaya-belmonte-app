import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  AlertController,
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonRefresher,
  IonRefresherContent,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ModalController,
  RefresherCustomEvent,
  ToastController,
  ViewWillEnter,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { ReceiptDownloadService } from './receipt-download.service';
import { DuesReviewActionsComponent } from './dues-review-actions.component';
import { PayProgressComponent, PayStatusPillComponent } from './payment-status.component';
import { IntegrityNoticeComponent } from '../../shared/integrity-notice.component';
import { COMMITTEE_ROLES } from '../../core/models/role';
import { SessionStore } from '../../core/session/session.store';
import { formatDate } from '../receipt/receipt';
import { RupeesPipe } from '../../shared/rupees.pipe';
import { FileViewerComponent } from '../applications/components/file-viewer.component';
import { DUES_RECORD_ROLES, DuesPayment, FlatYear, OCCUPANCIES, Occupancy, fyOptions, monthLabel, monthsSummary, rateFor, monthDayLabel, ordinal } from './dues.model';
import { DuesService } from './dues.service';
import { PayDuesComponent, PayKind } from './pay-dues.component';
import { RecordDuesComponent } from './record-dues.component';

/**
 * One flat's maintenance for a year: the 12 months (paid, pending, not yet
 * due) and its payments with receipts. Residents see their own flat at
 * /my-dues: they say whether they own or rent it (the committee confirms it
 * once), pay online and report the payment, and download receipts once it
 * is approved. The committee opens /dues/flat/:flatNo; the chairman and
 * secretary record or void payments.
 */
@Component({
  selector: 'app-dues-flat',
  imports: [DuesReviewActionsComponent, PayStatusPillComponent, PayProgressComponent, IntegrityNoticeComponent, 
    RouterLink,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonBackButton,
    IonTitle,
    IonContent,
    IonRefresher,
    IonRefresherContent,
    IonSelect,
    IonSelectOption,
    IonButton,
    IonIcon,
    IonSpinner,
    RupeesPipe,
    TranslatePipe,
    RecordDuesComponent,
    PayDuesComponent,
  ],
  templateUrl: './dues-flat.page.html',
  styleUrl: './dues-flat.page.scss',
})
export class DuesFlatPage implements ViewWillEnter {
  private readonly dues = inject(DuesService);
  private readonly i18n = inject(I18nService);
  private readonly session = inject(SessionStore);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  private readonly router = inject(Router);
  readonly receipts = inject(ReceiptDownloadService);
  private readonly modals = inject(ModalController);

  /** Route parameter (committee only; residents always get their own flat). */
  readonly flatNo = input<string>('');
  /** Optional query parameter ?fy=2026-27. */
  readonly fyParam = input<string>('', { alias: 'fy' });
  /** Optional query parameter ?pay=now or ?pay=paid: opens the pay screen straight away (from Home). */
  readonly payParam = input<string>('', { alias: 'pay' });
  /** Optional ?payment=MD-00012 (from the "To confirm" list): that payment is highlighted and scrolled to. */
  readonly focusPayment = input<string>('', { alias: 'payment' });

  readonly isCommittee = computed(() => COMMITTEE_ROLES.includes(this.session.role() ?? 'resident'));
  readonly data = signal<FlatYear | null>(null);
  readonly fy = signal('');
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly recording = signal(false);
  readonly paying = signal(false);
  readonly payKind = signal<PayKind>('pay');
  /** Months ticked when the pay screen opens (from a tapped month tile). */
  readonly payMonths = signal<number[]>([]);
  readonly savingOccupancy = signal(false);
  readonly occupancies = OCCUPANCIES;
  readonly canRecord = computed(() => DUES_RECORD_ROLES.includes(this.session.role() ?? 'resident'));
  /** Resident: at least one month left to pay (owner/tenant is asked on the pay screen if not given yet). */
  readonly canPay = computed(() => {
    const d = this.data();
    return !!d && !this.isCommittee() && d.paid.length + d.waiting.length < 12;
  });

  constructor() {
    // ?pay=now|paid (from Home): open the pay screen once the year has loaded, then drop the parameter.
    effect(() => {
      const want = this.payParam();
      if (!want || !this.data()) return;
      untracked(() => {
        if (this.canPay()) this.openPay(want === 'paid' || !this.data()!.upi ? 'paid' : 'pay');
        void this.router.navigate([], { queryParams: { pay: null }, queryParamsHandling: 'merge', replaceUrl: true });
      });
    });
  }

  openPay(kind: PayKind, months: number[] = []): void {
    this.payKind.set(kind);
    this.payMonths.set(months);
    this.paying.set(true);
  }

  /**
   * Resident taps a month tile: a month to pay opens the pay screen with it
   * ticked; a paid month opens its receipt; a month being checked says so.
   */
  async tapMonth(i: number): Promise<void> {
    const d = this.data();
    if (!d || this.isCommittee()) return;
    const s = this.state(i);
    if (s === 'paid') {
      const p = this.active().find((x) => x.months.includes(d.months[i]));
      if (p) this.openReceipt(p);
      return;
    }
    if (s === 'waiting') {
      await this.toast(this.i18n.t('dues.tapWaiting', { month: monthLabel(d.months[i]) }), 'medium');
      return;
    }
    if (this.canPay()) this.openPay(d.upi ? 'pay' : 'paid', [i]);
  }

  readonly years = computed(() => {
    const d = this.data();
    return d ? fyOptions(d.currentFy) : [];
  });
  readonly pendingAmount = computed(() => {
    const d = this.data();
    if (!d) return null;
    const monthly = rateFor(d.amounts, d.occupancy.value).monthly;
    const owed = d.pending.filter((i) => !d.waiting.includes(i)).length;
    return monthly && owed ? owed * monthly : null;
  });
  /** Due months not paid and not being checked. */
  readonly owed = computed(() => {
    const d = this.data();
    return d ? d.pending.filter((i) => !d.waiting.includes(i)).length : 0;
  });
  readonly rate = computed(() => {
    const d = this.data();
    return d && d.occupancy.value ? rateFor(d.amounts, d.occupancy.value) : null;
  });
  /** "Pay by the 10th of each month; ₹50 a day late fee after that..." (null when no late fees). */
  readonly rulesText = computed(() => {
    const r = this.data()?.rules;
    if (!r || (!r.monthlyLateFee && !r.yearlyLateFee)) return null;
    return this.i18n.t('dues.rulesLine', { day: ordinal(r.monthlyDueDay), monthly: r.monthlyLateFee, date: monthDayLabel(r.yearlyDueDate), yearly: r.yearlyLateFee });
  });
  readonly active = computed(() => (this.data()?.payments ?? []).filter((p) => p.status === 'Active'));
  readonly waitingList = computed(() => (this.data()?.payments ?? []).filter((p) => p.status === 'Pending'));
  readonly rejected = computed(() => (this.data()?.payments ?? []).filter((p) => p.status === 'Rejected'));
  readonly voided = computed(() => (this.data()?.payments ?? []).filter((p) => p.status === 'Void'));

  ionViewWillEnter(): void {
    if (!this.fy() && /^\d{4}-\d{2}$/.test(this.fyParam())) this.fy.set(this.fyParam());
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    const flatArg = this.isCommittee() ? this.flatNo() : undefined;
    // Show what was loaded before (e.g. on Home) at once; the fresh answer replaces it.
    const seen = this.dues.peekFlat(this.fy() || undefined, flatArg);
    if (seen && (!this.data() || this.data()!.flatNo !== seen.flatNo || this.data()!.fy !== seen.fy)) this.data.set(seen);
    try {
      const d = await this.dues.flat(this.fy() || undefined, flatArg);
      this.data.set(d);
      this.fy.set(d.fy);
      const focus = this.focusPayment();
      if (focus) {
        setTimeout(() => document.querySelector(`[data-payment="${CSS.escape(focus)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
      }
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    } finally {
      this.loading.set(false);
    }
  }

  /** After the committee approved / rejected a reported payment here. */
  async reviewed(): Promise<void> {
    await this.load();
  }

  async refresh(event: RefresherCustomEvent): Promise<void> {
    await this.load();
    await event.target.complete();
  }

  changeYear(value: unknown): void {
    if (typeof value === 'string' && value !== this.fy()) {
      this.fy.set(value);
      void this.load();
    }
  }

  state(i: number): 'paid' | 'waiting' | 'due' | 'later' {
    const d = this.data()!;
    if (d.paid.includes(i)) return 'paid';
    if (d.waiting?.includes(i)) return 'waiting';
    return d.pending.includes(i) ? 'due' : 'later';
  }

  monthName(key: string, short = false): string {
    return monthLabel(key, short);
  }

  summary(p: DuesPayment): string {
    return monthsSummary(p.months, p.fy, (k, params) => this.i18n.t(k, params));
  }

  date(iso: string): string {
    return formatDate(iso);
  }

  receiptLink(p: DuesPayment): string[] {
    return ['/dues/receipt', p.paymentId];
  }

  backHref(): string {
    return this.isCommittee() ? '/dues' : '/home';
  }

  async voidPayment(p: DuesPayment): Promise<void> {
    const alert = await this.alerts.create({
      header: this.i18n.t('dues.voidTitle', { id: p.paymentId }),
      message: this.i18n.t('dues.voidHelp'),
      inputs: [{ name: 'reason', type: 'textarea', placeholder: this.i18n.t('dues.voidReason'), attributes: { maxlength: 300 } }],
      buttons: [
        { text: this.i18n.t('common.cancel'), role: 'cancel' },
        {
          text: this.i18n.t('dues.voidConfirm'),
          role: 'destructive',
          handler: (v: { reason?: string }) => {
            const reason = (v.reason ?? '').trim();
            if (!reason) {
              void this.toast(this.i18n.t('dues.voidReasonRequired'), 'warning');
              return false;
            }
            void this.doVoid(p, reason);
            return true;
          },
        },
      ],
    });
    await alert.present();
  }

  private async doVoid(p: DuesPayment, reason: string): Promise<void> {
    try {
      await this.dues.void(p.paymentId, reason);
      await this.toast(this.i18n.t('dues.voided', { id: p.paymentId }), 'success');
      await this.load();
    } catch (err) {
      await this.toast(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'), 'danger');
    }
  }

  async onSaved(p: DuesPayment): Promise<void> {
    this.recording.set(false);
    await this.toast(this.i18n.t('dues.recorded', { id: p.paymentId, flat: p.flatNo }), 'success');
    await this.load();
  }

  /** Resident: owner or tenant; it sets the rate. */
  async chooseOccupancy(o: Occupancy): Promise<void> {
    this.savingOccupancy.set(true);
    try {
      await this.dues.setOccupancy(o);
      await this.toast(this.i18n.t('occ.saved', { choice: this.i18n.t('dues.occ.' + o) }), 'success');
      await this.load();
    } catch (err) {
      await this.toast(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'), 'danger');
    } finally {
      this.savingOccupancy.set(false);
    }
  }

  async changeOccupancy(): Promise<void> {
    const current = this.data()?.occupancy.value;
    const alert = await this.alerts.create({
      header: this.i18n.t('occ.changeTitle'),
      message: this.i18n.t('occ.changeHelp'),
      inputs: OCCUPANCIES.map((o) => ({ type: 'radio' as const, label: this.i18n.t('dues.occ.' + o), value: o, checked: o === current })),
      buttons: [
        { text: this.i18n.t('common.cancel'), role: 'cancel' },
        {
          text: this.i18n.t('common.save'),
          handler: (value: Occupancy) => {
            if (value && value !== current) void this.chooseOccupancy(value);
          },
        },
      ],
    });
    await alert.present();
  }

  async onPaid(p: DuesPayment): Promise<void> {
    this.paying.set(false);
    await this.toast(this.i18n.t('pay.sent', { id: p.paymentId }), 'success');
    await this.load();
  }

  /** The file the office added when approving or recording. */
  async viewOfficeFile(p: DuesPayment): Promise<void> {
    if (!p.officeFileId) return;
    const modal = await this.modals.create({ component: FileViewerComponent, componentProps: { fileId: p.officeFileId } });
    await modal.present();
  }

  async viewProof(p: DuesPayment): Promise<void> {
    const modal = await this.modals.create({ component: FileViewerComponent, componentProps: { fileId: p.proofFileId } });
    await modal.present();
  }

  openReceipt(p: DuesPayment): void {
    void this.router.navigate(this.receiptLink(p));
  }

  private async toast(message: string, color: string): Promise<void> {
    const t = await this.toasts.create({ message, color, duration: 3000, position: 'top' });
    await t.present();
  }
}
