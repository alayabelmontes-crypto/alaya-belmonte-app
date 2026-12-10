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
import { DuesOverview, DuesPayment, FlatDues, flatState, fyOptions, monthDayLabel, monthLabel, ordinal } from './dues.model';
import { DuesService } from './dues.service';
import { RecordDuesComponent } from './record-dues.component';
import { DuesInboxComponent } from './dues-inbox.component';
import { DuesSettingsComponent } from './dues-settings.component';
import { SessionStore } from '../../core/session/session.store';
import { DUES_RECORD_ROLES } from './dues.model';
import { ExportService } from '../exports/export.service';

type Show = 'pending' | 'paid' | 'all';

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
  readonly month = signal(-1);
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

  /** Expected amount still due (pending months x monthly rate), when a rate is set. */
  readonly outstanding = computed(() => {
    const d = this.data();
    return d && d.amounts.owner.monthly ? this.counts().pendingMonths * d.amounts.owner.monthly : null;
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
    try {
      const d = await this.dues.overview(this.fy() || undefined);
      this.data.set(d);
      this.fy.set(d.fy);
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
      void this.load();
    }
  }

  setShow(value: unknown): void {
    this.show.set(value === 'paid' || value === 'all' ? value : 'pending');
  }

  setMonth(value: unknown): void {
    this.month.set(typeof value === 'number' ? value : Number(value));
  }

  open(f: FlatDues): void {
    void this.router.navigate(['/dues/flat', f.flatNo], { queryParams: { fy: this.fy() } });
  }

  /** "paid", "due" (pending and already due) or "later" for month i of a flat. */
  dot(f: FlatDues, i: number): string {
    if (f.paid.includes(i)) return 'paid';
    return i < (this.data()?.dueCount ?? 0) ? 'due' : 'later';
  }

  stateText(f: FlatDues): string {
    switch (flatState(f)) {
      case 'yearly':
        return this.i18n.t('dues.state.yearly');
      case 'pending':
        return this.i18n.t('dues.state.pending', { n: f.pending });
      case 'paid':
        return this.i18n.t('dues.state.upToDate');
      default:
        return this.i18n.t('dues.state.nothingDue');
    }
  }

  stateClass(f: FlatDues): string {
    return flatState(f);
  }

  monthName(key: string): string {
    return monthLabel(key);
  }

  short(key: string): string {
    return monthLabel(key, true).charAt(0);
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
