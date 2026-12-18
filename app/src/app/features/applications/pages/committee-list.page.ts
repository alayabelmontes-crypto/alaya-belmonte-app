import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonLabel,
  IonList,
  IonNote,
  IonRefresher,
  IonRefresherContent,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToolbar,
  RefresherCustomEvent,
  ToastController,
  ViewWillEnter,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../../core/api/api.service';
import { I18nService } from '../../../core/i18n/i18n.service';
import { TranslatePipe } from '../../../core/i18n/translate.pipe';
import { ApplicationSummary, LIST_STATUSES, ListFilters, mainStatus } from '../application.model';
import { ApplicationsService } from '../applications.service';
import { StatusChipComponent } from '../components/status-chip.component';
import { ActionQueueComponent } from '../components/action-queue.component';
import { APPLICATION_TYPES, formType } from '../form-config';
import { ExportService } from '../../exports/export.service';

const PAGE_SIZE = 20;
const APP_NO = /^AB-?\d{1,6}$/i;

/**
 * Committee list: every application, newest first, with filters. A flat
 * number is searched through its blind index on the server (exact match).
 * Query parameters (?type=&status=) let the dashboard link to a filtered list.
 */
@Component({
  selector: 'app-committee-list',
  imports: [
    DatePipe,
    ReactiveFormsModule,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonRefresher,
    IonRefresherContent,
    IonList,
    IonItem,
    IonLabel,
    IonNote,
    IonIcon,
    IonInput,
    IonSelect,
    IonSelectOption,
    IonButton,
    IonSpinner,
    StatusChipComponent,
    ActionQueueComponent,
    TranslatePipe,
  ],
  templateUrl: './committee-list.page.html',
  styleUrl: './committee-list.page.scss',
})
export class CommitteeListPage implements ViewWillEnter {
  private readonly apps = inject(ApplicationsService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);
  private readonly exports = inject(ExportService);
  private readonly toasts = inject(ToastController);
  readonly exporting = signal(false);

  /** Optional query parameters. */
  readonly type = input<string>();
  readonly status = input<string>();

  readonly types = APPLICATION_TYPES;
  readonly statuses = LIST_STATUSES;
  readonly items = signal<ApplicationSummary[]>([]);
  readonly total = signal(0);
  readonly page = signal(1);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / PAGE_SIZE)));
  private initialised = false;
  /** "To act on" (default) or the full list with filters (also when the dashboard links to a filter). */
  readonly view = signal<'act' | 'all'>('act');
  readonly actCount = signal<number | null>(null);
  private readonly queue = viewChild(ActionQueueComponent);

  readonly filters = this.fb.nonNullable.group({
    type: [''],
    status: [''],
    search: [''],
    from: [''],
    to: [''],
  });

  ionViewWillEnter(): void {
    if (!this.initialised) {
      this.initialised = true;
      this.filters.patchValue({
        type: this.type() && formType(this.type()!) ? this.type()! : '',
        status: this.status() && (LIST_STATUSES as readonly string[]).includes(this.status()!) ? this.status()! : '',
      });
      if (this.type() || this.status()) this.view.set('all');
    }
    if (this.view() === 'act') {
      // The queue loads itself when it is first shown; later visits refresh it.
      setTimeout(() => void this.queue()?.load());
    } else {
      void this.load();
    }
  }

  setView(v: 'act' | 'all'): void {
    if (this.view() === v) return;
    this.view.set(v);
    if (v === 'all') void this.load();
    else setTimeout(() => void this.queue()?.load());
  }

  private request(): ListFilters {
    const v = this.filters.getRawValue();
    const search = v.search.trim().toUpperCase();
    const req: ListFilters = { type: v.type, status: v.status, from: v.from, to: v.to, page: this.page(), pageSize: PAGE_SIZE };
    if (search) {
      if (APP_NO.test(search)) {
        const digits = search.replace(/\D/g, '');
        req.appNo = 'AB-' + digits.padStart(5, '0');
      } else {
        req.flatNo = search;
      }
    }
    return req;
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    // The same list seen before in this sign-in shows at once; the fresh one replaces it.
    const last = this.apps.peekList(this.request());
    if (last) {
      this.items.set(last.items);
      this.total.set(last.total);
    }
    try {
      const res = await this.apps.list(this.request());
      this.items.set(res.items);
      this.total.set(res.total);
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    } finally {
      this.loading.set(false);
    }
  }

  /** Every application matching the filters (all pages) as an Excel file. */
  async exportExcel(): Promise<void> {
    if (this.exporting()) return;
    this.exporting.set(true);
    let message: string;
    let color = 'success';
    try {
      const n = await this.exports.applicationsXlsx(this.request());
      message = this.i18n.t('xl.exported', { n });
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

  search(): void {
    this.page.set(1);
    void this.load();
  }

  clear(): void {
    this.filters.reset();
    this.search();
  }

  go(page: number): void {
    this.page.set(Math.min(Math.max(1, page), this.pages()));
    void this.load();
  }

  async refresh(event: RefresherCustomEvent): Promise<void> {
    await (this.view() === 'act' ? this.queue()?.load() : this.load());
    await event.target.complete();
  }

  open(a: ApplicationSummary): void {
    if (!a.tampered) void this.router.navigate(['/applications', a.appNo]);
  }

  typeLabel(type: string): string {
    return formType(type)?.label ?? type;
  }

  icon(type: string): string {
    return formType(type)?.icon ?? 'document-text-outline';
  }

  statusOf(a: ApplicationSummary): string {
    return mainStatus(a);
  }
}
