import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertController, IonButton, IonContent, IonIcon, IonRefresher, IonRefresherContent, RefresherCustomEvent, ToastController, ViewWillEnter } from '@ionic/angular/standalone';

import { ApplicationSummary, TO_ACT_FILTERS, mainStatus } from '../../features/applications/application.model';
import { ApplicationsService } from '../../features/applications/applications.service';
import { StatusChipComponent } from '../../features/applications/components/status-chip.component';
import { APPLICATION_TYPES, formType } from '../../features/applications/form-config';
import { StickersService } from '../../features/stickers/stickers.service';
import { DuesService, HomeSummary } from '../../features/dues/dues.service';
import { ReceiptDownloadService } from '../../features/dues/receipt-download.service';
import { PayProgressComponent, PayStatusPillComponent } from '../../features/dues/payment-status.component';
import { FlatYear, OCCUPANCIES, Occupancy, fyOf, monthsSummary, rateFor } from '../../features/dues/dues.model';
import { AuthService } from '../../core/auth/auth.service';
import { RupeesPipe } from '../../shared/rupees.pipe';
import { formatRupees } from '../../features/receipt/receipt';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { COMMITTEE_ROLES } from '../../core/models/role';
import { SessionStore } from '../../core/session/session.store';

/** One accent colour per service tile (all AA on their tinted background). */
const TILE_TONES: Record<string, string> = {
  maintenance: 'amber',
  vehicleSticker: 'blue',
  rentAgreement: 'violet',
  liftUsage: 'teal',
  issue: 'rose',
};

interface Stat {
  labelKey: string;
  value: number | null;
  link: string;
  query?: Record<string, string>;
  icon: string;
  tone: string;
}

@Component({
  selector: 'app-home',
  imports: [PayStatusPillComponent, PayProgressComponent, DatePipe, IonContent, IonIcon, IonButton, IonRefresher, IonRefresherContent, RouterLink, RupeesPipe, StatusChipComponent, TranslatePipe],
  templateUrl: './home.page.html',
  styleUrl: './home.page.scss',
})
export class HomePage implements ViewWillEnter {
  private readonly session = inject(SessionStore);
  private readonly apps = inject(ApplicationsService);
  private readonly stickers = inject(StickersService);
  private readonly dues = inject(DuesService);
  private readonly i18n = inject(I18nService);
  private readonly auth = inject(AuthService);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  /** Owner or tenant is asked once per sign-in when it is missing. */
  private askedOccupancy = false;

  readonly user = this.session.user;
  readonly role = this.session.role;
  readonly isResident = computed(() => this.role() === 'resident');
  readonly isCommittee = computed(() => COMMITTEE_ROLES.includes(this.role() ?? 'resident'));
  readonly isSupervisor = computed(() => this.role() === 'supervisor');
  readonly services = APPLICATION_TYPES.map((type) => ({ type, tone: TILE_TONES[type] ?? 'blue', ...formType(type)! }));
  readonly recent = signal<ApplicationSummary[] | null>(null);
  readonly stats = signal<Stat[]>([]);
  /** Resident: own flat's maintenance this year. */
  readonly myDues = signal<FlatYear | null>(null);
  /** Payments this resident reported that the committee has not checked yet. */
  /** The resident's most recent approved payment, for a one-tap receipt download. */
  readonly myLatestPaid = computed(() =>
    (this.myDues()?.payments ?? [])
      .filter((p) => p.status === 'Active')
      .sort((a, b) => (b.receivedOn + b.createdAt).localeCompare(a.receivedOn + a.createdAt))[0] ?? null,
  );
  readonly receipts = inject(ReceiptDownloadService);
  readonly myWaiting = computed(() => (this.myDues()?.payments ?? []).filter((p) => p.status === 'Pending'));
  /** Due months not paid and not being checked by the committee. */
  readonly myOwed = computed(() => {
    const d = this.myDues();
    return d ? d.pending.filter((i) => !(d.waiting ?? []).includes(i)).length : 0;
  });
  readonly myDuesAmount = computed(() => {
    const d = this.myDues();
    if (!d) return null;
    const monthly = rateFor(d.amounts, d.occupancy.value).monthly;
    const owed = d.pending.filter((i) => !(d.waiting ?? []).includes(i)).length;
    return monthly && owed ? owed * monthly : null;
  });

  readonly greeting = computed(() => {
    const h = new Date().getHours();
    return this.i18n.t(h < 12 ? 'home.greeting.morning' : h < 17 ? 'home.greeting.afternoon' : 'home.greeting.evening');
  });
  readonly firstName = computed(() => (this.user()?.name ?? '').split(' ')[0]);

  ionViewWillEnter(): void {
    void this.load();
  }

  async refresh(event: RefresherCustomEvent): Promise<void> {
    await this.load();
    await event.target.complete();
  }

  /**
   * Small summaries for the role. What was shown last time in this sign-in
   * appears at once, then the fresh numbers replace it. Failures just leave
   * the numbers empty.
   */
  async load(): Promise<void> {
    try {
      if (this.isResident()) {
        const recent = this.apps.peekMine();
        if (recent) this.recent.set(recent.slice(0, 3));
        const lastDues = this.dues.peekFlat();
        if (lastDues) this.myDues.set(lastDues);
        const [mine, dues] = await Promise.all([this.apps.mine(), this.dues.flat().catch(() => null)]);
        this.recent.set(mine.slice(0, 3));
        this.myDues.set(dues);
        if (dues && !dues.occupancy.value && !this.askedOccupancy) {
          this.askedOccupancy = true;
          void this.askOccupancy(dues);
        }
      } else if (this.isCommittee()) {
        const last = this.dues.peekHomeSummary();
        if (last && !this.stats().length) this.stats.set(this.committeeStats(last));
        const stats = this.committeeStats(await this.dues.homeSummary());
        if (this.role() === 'admin') {
          const toIssue = (await this.stickers.list()).filter((s) => s.stickerStatus === 'Pending').length;
          stats.push({ labelKey: 'stickers.toIssue', value: toIssue, link: '/stickers', icon: 'car-outline', tone: 'teal' });
        }
        this.stats.set(stats);
        this.prefetchCommittee();
      } else if (this.isSupervisor()) {
        const toIssue = (await this.stickers.list()).filter((s) => s.stickerStatus === 'Pending').length;
        this.stats.set([{ labelKey: 'stickers.toIssue', value: toIssue, link: '/stickers', icon: 'car-outline', tone: 'teal' }]);
      }
    } catch {
      // The screens themselves show errors; the home page stays usable.
    }
  }

  private committeeStats(sum: HomeSummary): Stat[] {
    return [
      { labelKey: 'home.duesToConfirm', value: sum.duesToConfirm, link: '/dues', icon: 'checkmark-done-outline', tone: 'teal' },
      { labelKey: 'home.pending', value: sum.pendingApplications, link: '/applications', query: { status: 'Pending' }, icon: 'time-outline', tone: 'amber' },
      { labelKey: 'home.openComplaints', value: sum.openIssues, link: '/applications', query: { type: 'issue', status: 'Open' }, icon: 'construct-outline', tone: 'rose' },
      { labelKey: 'home.duesPending', value: sum.duesPendingFlats, link: '/dues', icon: 'wallet-outline', tone: 'violet' },
      { labelKey: 'home.allApplications', value: sum.allApplications, link: '/applications', icon: 'file-tray-full-outline', tone: 'blue' },
    ];
  }

  /**
   * Once per sign-in, loads the chairman's / secretary's main screens in the
   * background (to act on, maintenance), so they open at once.
   */
  private prefetchCommittee(): void {
    if (this.apps.peekList(TO_ACT_FILTERS) && this.dues.peekOverview()) return;
    void Promise.allSettled([this.apps.list(TO_ACT_FILTERS), this.dues.overview(), this.dues.inbox()]);
  }

  /** Asked once after signing in if the resident never said (it sets the maintenance rate). */
  private async askOccupancy(d: FlatYear): Promise<void> {
    const rate = (o: Occupancy) => formatRupees(o === 'Owner' ? d.amounts.owner.monthly : d.amounts.tenant.monthly);
    const alert = await this.alerts.create({
      header: this.i18n.t('occ.question'),
      message: this.i18n.t('occ.askHelp'),
      backdropDismiss: false,
      cssClass: 'occupancy-alert',
      inputs: OCCUPANCIES.map((o, i) => ({
        type: 'radio' as const,
        label: `${this.i18n.t('dues.occ.' + o)} · ${this.i18n.t('pay.perMonth', { amount: rate(o) })}`,
        value: o,
        checked: i === 0,
      })),
      buttons: [
        { text: this.i18n.t('occ.later'), role: 'cancel' },
        { text: this.i18n.t('common.save'), handler: (o: Occupancy) => void this.saveOccupancy(o) },
      ],
    });
    await alert.present();
  }

  private async saveOccupancy(o: Occupancy): Promise<void> {
    try {
      await this.dues.setOccupancy(o);
      await this.auth.refreshMe();
      const t = await this.toasts.create({ message: this.i18n.t('occ.saved', { choice: this.i18n.t('dues.occ.' + o) }), color: 'success', duration: 2500, position: 'top' });
      await t.present();
      await this.load();
    } catch {
      // Asked again on the maintenance and pay screens.
    }
  }

  typeLabel(type: string): string {
    return formType(type)?.label ?? type;
  }

  icon(type: string): string {
    return formType(type)?.icon ?? 'document-text-outline';
  }

  status(a: ApplicationSummary): string {
    return mainStatus(a);
  }

  /** "Jul 2026", "Apr–Jun 2026" or "Full year 2026-27". */
  monthsText(keys: string[]): string {
    if (!keys.length) return '';
    return monthsSummary(keys, fyOf(`${keys[0]}-01`), (k, p) => this.i18n.t(k, p));
  }
}
