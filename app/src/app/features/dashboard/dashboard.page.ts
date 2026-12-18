import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  IonButton,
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
  RefresherCustomEvent,
  ViewWillEnter,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { IntegrityNoticeComponent } from '../../shared/integrity-notice.component';
import { formType } from '../applications/form-config';
import { fyOptions, monthLabel } from '../dues/dues.model';
import { formatRupees } from '../receipt/receipt';
import { BarItem, BarListComponent } from './charts/bar-list.component';
import { ChartCardComponent, TableView } from './charts/chart-card.component';
import { ColumnChartComponent } from './charts/column-chart.component';
import { MeterItem, MeterListComponent } from './charts/meter-list.component';
import { Dashboard, percent } from './dashboard.model';
import { DashboardService } from './dashboard.service';

interface Tile {
  label: string;
  value: string;
  note?: string;
  link?: string;
  query?: Record<string, string>;
  test?: string;
}

/**
 * Committee dashboard for one financial year: applications, complaints and
 * maintenance at a glance. One year filter scopes everything. Numbers come
 * from the server as totals only.
 */
@Component({
  selector: 'app-dashboard',
  imports: [IntegrityNoticeComponent, 
    DatePipe,
    NgTemplateOutlet,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonRefresher,
    IonRefresherContent,
    IonSelect,
    IonSelectOption,
    IonButton,
    IonIcon,
    IonSpinner,
    TranslatePipe,
    ChartCardComponent,
    ColumnChartComponent,
    BarListComponent,
    MeterListComponent,
  ],
  templateUrl: './dashboard.page.html',
  styleUrl: './dashboard.page.scss',
})
export class DashboardPage implements ViewWillEnter {
  private readonly service = inject(DashboardService);
  private readonly i18n = inject(I18nService);

  readonly data = signal<Dashboard | null>(null);
  readonly fy = signal('');
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  private readonly t = (key: string, params?: Record<string, string | number>) => this.i18n.t(key, params);
  private readonly num = (n: number) => n.toLocaleString('en-IN');

  readonly years = computed(() => {
    const d = this.data();
    return d ? fyOptions(d.currentFy) : [];
  });
  readonly monthShort = computed(() => (this.data()?.months ?? []).map((m) => monthLabel(m, true)));
  readonly monthLong = computed(() => (this.data()?.months ?? []).map((m) => monthLabel(m)));
  /** Months after this one have not happened yet. */
  readonly future = computed(() => {
    const d = this.data();
    if (!d) return [];
    const thisMonth = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 7);
    return d.months.map((m) => m > thisMonth);
  });
  readonly notDue = computed(() => {
    const d = this.data();
    return d ? d.months.map((_, i) => i >= d.dues.dueCount) : [];
  });

  readonly appTiles = computed<Tile[]>(() => {
    const a = this.data()?.applications;
    const c = this.data()?.complaints;
    if (!a || !c) return [];
    const requests = a.total - c.total;
    const decided = a.approved + a.rejected;
    return [
      { label: this.t('dash.requests'), value: this.num(requests), note: this.t('dash.requestsNote'), link: '/applications', test: 'tile-requests' },
      { label: this.t('dash.waiting'), value: this.num(a.pending), link: '/applications', query: { status: 'Pending' }, test: 'tile-waiting' },
      { label: this.t('dash.approved'), value: this.num(a.approved), note: decided ? this.t('dash.ofDecided', { pct: percent(a.approved, decided) ?? 0 }) : '' },
      { label: this.t('dash.rejected'), value: this.num(a.rejected) },
    ];
  });

  readonly complaintTiles = computed<Tile[]>(() => {
    const c = this.data()?.complaints;
    if (!c) return [];
    const tiles: Tile[] = [
      { label: this.t('dash.complaints'), value: this.num(c.total), link: '/applications', query: { type: 'issue' } },
      { label: this.t('dash.open'), value: this.num(c.open), link: '/applications', query: { type: 'issue', status: 'Open' }, test: 'tile-open' },
      {
        label: this.t('dash.avgDays'),
        value: c.avgDays === null ? '–' : this.t('dash.days', { n: c.avgDays }),
        note: this.t('dash.resolvedCount', { n: c.resolved }),
      },
      {
        label: this.t('dash.rating'),
        value: c.avgRating === null ? '–' : `★ ${c.avgRating}`,
        note: c.rated ? this.t('dash.ratedCount', { n: c.rated }) : this.t('dash.noRatings'),
        test: 'tile-rating',
      },
    ];
    return tiles;
  });

  readonly duesTiles = computed<Tile[]>(() => {
    const d = this.data()?.dues;
    if (!d) return [];
    const rate = percent(d.paidFlatMonths, d.dueFlatMonths);
    return [
      { label: this.t('dash.collected'), value: formatRupees(d.collected), link: '/dues', test: 'tile-collected' },
      { label: this.t('dash.collectionRate'), value: rate === null ? '–' : rate + '%', note: this.t('dash.collectionRateNote') },
      { label: this.t('dash.flatsPending'), value: this.num(d.pendingFlats), note: this.t('dash.ofFlats', { n: d.flats }), link: '/dues', test: 'tile-flats-pending' },
    ];
  });

  readonly typeItems = computed<BarItem[]>(() =>
    (this.data()?.applications.byType ?? []).map((x) => ({ label: formType(x.type)?.label ?? x.type, value: x.count })),
  );
  readonly categoryItems = computed<BarItem[]>(() =>
    (this.data()?.complaints.byCategory ?? []).map((x) => ({ label: x.category, value: x.count })),
  );
  readonly blockItems = computed<MeterItem[]>(() => {
    const d = this.data()?.dues;
    if (!d) return [];
    return d.byBlock.map((b) => ({
      label: this.t('flat.block', { block: b.block }),
      percent: percent(b.paidMonths, b.flats * d.dueCount),
      note: this.t('dash.blockNote', { pending: b.pendingFlats, flats: b.flats }),
    }));
  });

  readonly flatsFormat = (v: number) => this.num(v);
  readonly flatsDescribe = (v: number) => {
    const d = this.data()?.dues;
    return d ? this.t('dash.flatsPaidOf', { n: this.num(v), total: d.flats, pct: percent(v, d.flats) ?? 0 }) : String(v);
  };
  readonly countDescribe = (v: number) => this.t('dash.received', { n: this.num(v) });

  monthTable(values: number[], valueHead: string, muted: boolean[] = []): TableView {
    return {
      head: [this.t('dues.month'), valueHead],
      rows: this.monthLong().map((m, i) => [m, muted[i] ? '–' : this.num(values[i] ?? 0)]),
    };
  }

  listTable(items: BarItem[], nameHead: string): TableView {
    const total = items.reduce((n, b) => n + b.value, 0);
    return {
      head: [nameHead, this.t('dash.count'), this.t('dash.share')],
      rows: items.map((b) => [b.label, this.num(b.value), (percent(b.value, total) ?? 0) + '%']),
    };
  }

  blockTable(): TableView {
    return {
      head: [this.t('dues.blockFilter'), this.t('dash.collectionRate'), this.t('dash.flatsPending')],
      rows: this.blockItems().map((b, i) => [b.label, b.percent === null ? '–' : b.percent + '%', this.num(this.data()!.dues.byBlock[i].pendingFlats)]),
    };
  }

  ionViewWillEnter(): void {
    void this.load();
  }

  async load(fresh = false): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    // Seen before in this sign-in: show it at once while it refreshes.
    const last = fresh ? null : this.service.peek(this.fy() || undefined);
    if (last && !this.data()) this.data.set(last);
    try {
      const d = await this.service.load(this.fy() || undefined, fresh);
      this.data.set(d);
      this.fy.set(d.fy);
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    } finally {
      this.loading.set(false);
    }
  }

  async refresh(event: RefresherCustomEvent): Promise<void> {
    await this.load(true);
    await event.target.complete();
  }

  changeYear(value: unknown): void {
    if (typeof value === 'string' && value !== this.fy()) {
      this.fy.set(value);
      void this.load();
    }
  }
}
