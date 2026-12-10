import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonButton, IonContent, IonIcon, IonRefresher, IonRefresherContent, RefresherCustomEvent, ViewWillEnter } from '@ionic/angular/standalone';

import { ApplicationSummary, mainStatus } from '../../features/applications/application.model';
import { ApplicationsService } from '../../features/applications/applications.service';
import { StatusChipComponent } from '../../features/applications/components/status-chip.component';
import { APPLICATION_TYPES, formType } from '../../features/applications/form-config';
import { StickersService } from '../../features/stickers/stickers.service';
import { DuesService } from '../../features/dues/dues.service';
import { FlatYear, rateFor } from '../../features/dues/dues.model';
import { RupeesPipe } from '../../shared/rupees.pipe';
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
  imports: [DatePipe, IonContent, IonIcon, IonButton, IonRefresher, IonRefresherContent, RouterLink, RupeesPipe, StatusChipComponent, TranslatePipe],
  templateUrl: './home.page.html',
  styleUrl: './home.page.scss',
})
export class HomePage implements ViewWillEnter {
  private readonly session = inject(SessionStore);
  private readonly apps = inject(ApplicationsService);
  private readonly stickers = inject(StickersService);
  private readonly dues = inject(DuesService);
  private readonly i18n = inject(I18nService);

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

  /** Small summaries for the role. Failures just leave the numbers empty. */
  async load(): Promise<void> {
    try {
      if (this.isResident()) {
        const [mine, dues] = await Promise.all([this.apps.mine(), this.dues.flat().catch(() => null)]);
        this.recent.set(mine.slice(0, 3));
        this.myDues.set(dues);
      } else if (this.isCommittee()) {
        const [pending, open, all, dues, inbox] = await Promise.all([
          this.apps.list({ status: 'Pending', pageSize: 1 }),
          this.apps.list({ type: 'issue', status: 'Open', pageSize: 1 }),
          this.apps.list({ pageSize: 1 }),
          this.dues.overview().catch(() => null),
          this.dues.inbox().catch(() => null),
        ]);
        const stats: Stat[] = [
          {
            labelKey: 'home.duesToConfirm',
            value: inbox ? inbox.payments.length + inbox.occupancy.length : null,
            link: '/dues',
            icon: 'checkmark-done-outline',
            tone: 'teal',
          },
          { labelKey: 'home.pending', value: pending.total, link: '/applications', query: { status: 'Pending' }, icon: 'time-outline', tone: 'amber' },
          { labelKey: 'home.openComplaints', value: open.total, link: '/applications', query: { type: 'issue', status: 'Open' }, icon: 'construct-outline', tone: 'rose' },
          { labelKey: 'home.duesPending', value: dues ? dues.flats.filter((f) => f.pending > 0).length : null, link: '/dues', icon: 'wallet-outline', tone: 'violet' },
          { labelKey: 'home.allApplications', value: all.total, link: '/applications', icon: 'file-tray-full-outline', tone: 'blue' },
        ];
        if (this.role() === 'admin') {
          const toIssue = (await this.stickers.list()).filter((s) => s.stickerStatus === 'Pending').length;
          stats.push({ labelKey: 'stickers.toIssue', value: toIssue, link: '/stickers', icon: 'car-outline', tone: 'teal' });
        }
        this.stats.set(stats);
      } else if (this.isSupervisor()) {
        const toIssue = (await this.stickers.list()).filter((s) => s.stickerStatus === 'Pending').length;
        this.stats.set([{ labelKey: 'stickers.toIssue', value: toIssue, link: '/stickers', icon: 'car-outline', tone: 'teal' }]);
      }
    } catch {
      // The screens themselves show errors; the home page stays usable.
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
}
