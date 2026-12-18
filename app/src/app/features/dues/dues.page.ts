import { Component, computed, inject, input, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import {
  IonButton,
  IonContent,
  IonFab,
  IonFabButton,
  IonHeader,
  IonIcon,
  IonLabel,
  IonRefresher,
  IonRefresherContent,
  IonSearchbar,
  IonSegment,
  IonSegmentButton,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToolbar,
  RefresherCustomEvent,
  ToastController,
  ViewWillEnter,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { IntegrityNoticeComponent } from '../../shared/integrity-notice.component';
import { SOCIETY, flatMatches } from '../../core/society/society';
import { RupeesPipe } from '../../shared/rupees.pipe';
import { formatRupees } from '../receipt/receipt';
import { DuesOverview, DuesPayment, FlatDues, flatState, fyOptions, monthDayLabel, monthLabel, ordinal } from './dues.model';
import { DuesService } from './dues.service';
import { RecordDuesComponent } from './record-dues.component';
import { DuesInboxComponent } from './dues-inbox.component';
import { DuesSettingsComponent } from './dues-settings.component';
import { SessionStore } from '../../core/session/session.store';
import { DUES_RECORD_ROLES } from './dues.model';
import { ExportService } from '../exports/export.service';

type Show = 'pending' | 'paid' | 'all';

/** Figures shown on one flat's card in the list. */
interface FlatCard {
  dueMonths: number;
  dueAmount: number;
  waiting: number;
  paidDue: number;
  paidPct: number;
  waitPct: number;
  tone: 'tone-due' | 'tone-wait' | 'tone-ok' | 'tone-none';
}

/**
 * Committee view of society maintenance: every flat's 12 months for a
 * year, who is pending, and how much was collected. Payments are recorded
 * here or from a flat's page.
 */
@Component({
  selector: 'app-dues',
  imports: [IntegrityNoticeComponent, 
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonRefresher,
    IonRefresherContent,
    IonSelect,
    IonSelectOption,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    IonSearchbar,
    IonButton,
    IonIcon,
    IonSpinner,
    IonFab,
    IonFabButton,
    RupeesPipe,
    TranslatePipe,
    RecordDuesComponent,
    DuesInboxComponent,
    DuesSettingsComponent,
  ],
  templateUrl: './dues.page.html',
  styleUrl: './dues.page.scss',
})
export class DuesPage implements ViewWillEnter {
  private readonly dues = inject(DuesService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastController);
  private readonly exports = inject(ExportService);
  private readonly session = inject(SessionStore);
  readonly exporting = signal(false);
  private readonly inbox = viewChild(DuesInboxComponent);
  /** Only the chairman and secretary record payments; the admin sees the figures. */
  readonly canRecord = computed(() => DUES_RECORD_ROLES.includes(this.session.role() ?? 'resident'));

  /** Optional query parameter ?fy=2026-27. */
  readonly fyParam = input<string>('', { alias: 'fy' });
  /** ?review=MD-00012 (or =occupancy) from the email to the chairman and secretary. */
  readonly reviewParam = input<string>('', { alias: 'review' });

  readonly data = signal<DuesOverview | null>(null);
  readonly fy = signal('');
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly show = signal<Show>('pending');
  readonly block = signal('');
  /** Month shown (index in the year), -1 = the whole year. Opens on the current month. */
  readonly month = signal(-1);
  /** The user picked a month (or the whole year) themselves: keep it on reload. */
  private monthChosen = false;
  readonly query = signal('');
  readonly recording = signal(false);
  readonly settingsOpen = signal(false);

  /** "Pay by the 10th; ₹50 a day after that..." for the committee (null when no late fees). */
  readonly rulesText = computed(() => {
    const r = this.data()?.rules;
    if (!r || (!r.monthlyLateFee && !r.yearlyLateFee)) return null;
    return this.i18n.t('dues.rulesLine', { day: ordinal(r.monthlyDueDay), monthly: r.monthlyLateFee, date: monthDayLabel(r.yearlyDueDate), yearly: r.yearlyLateFee });
  });

  async onSettingsSaved(): Promise<void> {
    this.settingsOpen.set(false);
    const t = await this.toasts.create({ message: this.i18n.t('duesSet.saved'), duration: 2500, color: 'success' });
    await t.present();
    void this.load();
  }
  readonly blocks = SOCIETY.blocks;

  readonly years = computed(() => {
    const d = this.data();
    return d ? fyOptions(d.currentFy) : [];
  });

  readonly counts = computed(() => {
    const flats = this.data()?.flats ?? [];
    const pending = flats.filter((f) => f.pending > 0);
    return {
      pending: pending.length,
      paid: flats.length - pending.length,
      pendingMonths: pending.reduce((n, f) => n + f.pending, 0),
    };
  });

  /** Amount still due over all flats (owner or tenant rate per flat; months waiting for approval left out), when a rate is set. */
  readonly outstanding = computed(() => {
    const d = this.data();
    if (!d || (!d.amounts.owner.monthly && !d.amounts.tenant.monthly)) return null;
    return d.flats.reduce((sum, f) => sum + this.card(f).dueAmount, 0);
  });

  readonly visible = computed(() => {
    const d = this.data();
    if (!d) return [];
    const q = this.query().trim();
    const m = this.month();
    return d.flats.filter((f) => {
      if (this.block() && !f.flatNo.startsWith(this.block() + '-')) return false;
      if (q && !flatMatches(f.flatNo, q)) return false;
      if (m >= 0) {
        const paidMonth = f.paid.includes(m);
        if (this.show() === 'pending' && paidMonth) return false;
        if (this.show() === 'paid' && !paidMonth) return false;
        return true;
      }
      if (this.show() === 'pending') return f.pending > 0;
      if (this.show() === 'paid') return f.pending === 0;
      return true;
    });
  });

  ionViewWillEnter(): void {
    if (!this.fy() && /^\d{4}-\d{2}$/.test(this.fyParam())) this.fy.set(this.fyParam());
    void this.inbox()?.load();
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    // Seen before in this sign-in (or loaded ahead from Home): show it at once.
    const last = this.dues.peekOverview(this.fy() || undefined);
    if (last && !this.data()) this.data.set(last);
    try {
      const d = await this.dues.overview(this.fy() || undefined);
      this.data.set(d);
      this.fy.set(d.fy);
      if (!this.monthChosen) this.month.set(d.fy === d.currentFy && d.dueCount > 0 ? d.dueCount - 1 : -1);
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    } finally {
      this.loading.set(false);
    }
  }

  async refresh(event: RefresherCustomEvent): Promise<void> {
    await Promise.all([this.load(), this.inbox()?.load(true)]);
    await event.target.complete();
  }

  changeYear(value: unknown): void {
    if (typeof value === 'string' && value !== this.fy()) {
      this.fy.set(value);
      this.month.set(-1);
      this.monthChosen = false;
      void this.load();
    }
  }

  setShow(value: unknown): void {
    this.show.set(value === 'paid' || value === 'all' ? value : 'pending');
  }

  setMonth(value: unknown): void {
    this.month.set(typeof value === 'number' ? value : Number(value));
    this.monthChosen = true;
  }

  /** The current month of this year, or -1 when the year shown is not this year. */
  readonly thisMonth = computed(() => {
    const d = this.data();
    return d && d.fy === d.currentFy && d.dueCount > 0 ? d.dueCount - 1 : -1;
  });

  /** For the month shown: how many flats paid, are waiting for approval, or did not pay (block and search applied). */
  readonly monthCounts = computed(() => {
    const d = this.data();
    const m = this.month();
    const out = { paid: 0, waiting: 0, due: 0 };
    if (!d || m < 0) return out;
    const q = this.query().trim();
    for (const f of d.flats) {
      if (this.block() && !f.flatNo.startsWith(this.block() + '-')) continue;
      if (q && !flatMatches(f.flatNo, q)) continue;
      const st = this.dot(f, m);
      if (st === 'paid') out.paid++;
      else if (st === 'waiting') out.waiting++;
      else out.due++;
    }
    return out;
  });

  /** Text under the flat number on a month tile. */
  tileText(f: FlatDues, m: number): string {
    switch (this.dot(f, m)) {
      case 'paid':
        return this.i18n.t('dues.tile.paid');
      case 'waiting':
        return this.i18n.t('dues.tile.waiting');
      case 'due': {
        const r = this.rate(f);
        return r ? this.i18n.t('dues.tile.due', { amount: formatRupees(r) }) : this.i18n.t('dues.tile.notPaid');
      }
      default:
        return this.i18n.t('dues.tile.later');
    }
  }

  open(f: FlatDues): void {
    void this.router.navigate(['/dues/flat', f.flatNo], { queryParams: { fy: this.fy() } });
  }

  /** "paid", "waiting" (reported, not yet approved), "due" (already due) or "later" for month i of a flat. */
  dot(f: FlatDues, i: number): 'paid' | 'waiting' | 'due' | 'later' {
    if (f.paid.includes(i)) return 'paid';
    if (f.waiting?.includes(i)) return 'waiting';
    return i < (this.data()?.dueCount ?? 0) ? 'due' : 'later';
  }

  /** Monthly rate for a flat: the tenant rate when it is rented, else the owner rate. */
  private rate(f: FlatDues): number {
    const a = this.data()?.amounts;
    if (!a) return 0;
    return f.occupancy === 'Tenant' ? a.tenant.monthly : a.owner.monthly;
  }

  /** Figures for a flat's card: what is still due (not counting months waiting for approval) and the progress. */
  card(f: FlatDues): FlatCard {
    const dueCount = this.data()?.dueCount ?? 0;
    let dueMonths = 0;
    let waiting = 0;
    let paidDue = 0;
    for (let i = 0; i < dueCount; i++) {
      const st = this.dot(f, i);
      if (st === 'paid') paidDue++;
      else if (st === 'waiting') waiting++;
      else dueMonths++;
    }
    const pct = (n: number) => (dueCount ? Math.round((n / dueCount) * 100) : 0);
    const tone = dueMonths ? 'tone-due' : waiting ? 'tone-wait' : dueCount ? 'tone-ok' : 'tone-none';
    return { dueMonths, dueAmount: dueMonths * this.rate(f), waiting, paidDue, paidPct: pct(paidDue), waitPct: pct(waiting), tone };
  }

  stateText(f: FlatDues): string {
    switch (flatState(f)) {
      case 'yearly':
        return this.i18n.t('dues.state.yearly');
      case 'pending': {
        const c = this.card(f);
        return c.dueMonths ? this.i18n.t('dues.state.pending', { n: c.dueMonths }) : this.i18n.t('dues.state.waiting');
      }
      case 'paid':
        return this.i18n.t('dues.state.upToDate');
      default:
        return this.i18n.t('dues.state.nothingDue');
    }
  }

  stateClass(f: FlatDues): string {
    const st = flatState(f);
    return st === 'pending' && !this.card(f).dueMonths ? 'waiting' : st;
  }

  monthName(key: string): string {
    return monthLabel(key);
  }

  short(key: string): string {
    return monthLabel(key, true).slice(0, 3);
  }

  /** This year's flats and payments as an Excel file. */
  async exportExcel(): Promise<void> {
    if (this.exporting() || !this.fy()) return;
    this.exporting.set(true);
    let message: string;
    let color = 'success';
    try {
      const n = await this.exports.duesXlsx(this.fy());
      message = this.i18n.t('xl.duesExported', { n, fy: this.fy() });
    } catch (err) {
      console.error(err);
      message = err instanceof ApiRequestError ? err.message : this.i18n.t('xl.failed');
      color = 'danger';
    } finally {
      this.exporting.set(false);
    }
    const toast = await this.toasts.create({ message, color, duration: 3500, position: 'top' });
    await toast.present();
  }

  async onSaved(p: DuesPayment): Promise<void> {
    this.recording.set(false);
    const toast = await this.toasts.create({
      message: this.i18n.t('dues.recorded', { id: p.paymentId, flat: p.flatNo }),
      color: 'success',
      duration: 3000,
      position: 'top',
    });
    await toast.present();
    await this.load();
  }
}
