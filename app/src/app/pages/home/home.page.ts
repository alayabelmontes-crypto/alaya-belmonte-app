import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonButton, IonContent, IonIcon, IonRefresher, IonRefresherContent, RefresherCustomEvent, ViewWillEnter } from '@ionic/angular/standalone';

import { ApplicationSummary, mainStatus } from '../../features/applications/application.model';
import { ApplicationsService } from '../../features/applications/applications.service';
import { StatusChipComponent } from '../../features/applications/components/status-chip.component';
import { APPLICATION_TYPES, formType } from '../../features/applications/form-config';
import { StickersService } from '../../features/stickers/stickers.service';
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
  imports: [DatePipe, IonContent, IonIcon, IonButton, IonRefresher, IonRefresherContent, RouterLink, StatusChipComponent, TranslatePipe],
  templateUrl: './home.page.html',
  styleUrl: './home.page.scss',
})
export class HomePage implements ViewWillEnter {
  private readonly session = inject(SessionStore);
  private readonly apps = inject(ApplicationsService);
  private readonly stickers = inject(StickersService);
  private readonly i18n = inject(I18nService);

  readonly user = this.session.user;
  readonly role = this.session.role;
  readonly isResident = computed(() => this.role() === 'resident');
  readonly isCommittee = computed(() => COMMITTEE_ROLES.includes(this.role() ?? 'resident'));
  readonly isSupervisor = computed(() => this.role() === 'supervisor');
  readonly services = APPLICATION_TYPES.map((type) => ({ type, tone: TILE_TONES[type] ?? 'blue', ...formType(type)! }));
  readonly recent = signal<ApplicationSummary[] | null>(null);
  readonly stats = signal<Stat[]>([]);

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
        this.recent.set((await this.apps.mine()).slice(0, 3));
      } else if (this.isCommittee()) {
        const [pending, all] = await Promise.all([
          this.apps.list({ status: 'Pending', pageSize: 1 }),
          this.apps.list({ pageSize: 1 }),
        ]);
        const stats: Stat[] = [
          { labelKey: 'home.pending', value: pending.total, link: '/applications', query: { status: 'Pending' }, icon: 'time-outline', tone: 'amber' },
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
