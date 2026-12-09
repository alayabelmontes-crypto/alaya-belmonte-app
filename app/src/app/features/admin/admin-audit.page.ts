import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { AuditEntry, AuditFilters, AuditPage, actionLabel, detailLines, istText } from './admin.model';
import { AdminService } from './admin.service';

/** Admin: who did what and when. Newest first, 50 per page, with filters. */
@Component({
  selector: 'app-admin-audit',
  imports: [
    FormsModule,
    IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonButton, IonIcon,
    IonInput, IonSelect, IonSelectOption, IonSpinner,
    TranslatePipe,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/admin"></ion-back-button></ion-buttons>
        <ion-title>{{ 'audit.title' | t }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <main class="page-narrow">
        <form class="surface filters" (ngSubmit)="search()" role="search">
          <ion-select [(ngModel)]="filters.action" name="action" data-field="audit-action"
            [label]="'audit.action' | t" labelPlacement="stacked" fill="outline" interface="popover">
            <ion-select-option value="">{{ 'audit.any' | t }}</ion-select-option>
            @for (a of actions(); track a) {
              <ion-select-option [value]="a">{{ label(a) }}</ion-select-option>
            }
          </ion-select>
          <ion-select [(ngModel)]="filters.result" name="result" data-field="audit-result"
            [label]="'audit.result' | t" labelPlacement="stacked" fill="outline" interface="popover">
            <ion-select-option value="">{{ 'audit.any' | t }}</ion-select-option>
            <ion-select-option value="ok">{{ 'audit.res.ok' | t }}</ion-select-option>
            <ion-select-option value="invalid">{{ 'audit.res.invalid' | t }}</ion-select-option>
            <ion-select-option value="problems">{{ 'audit.res.problems' | t }}</ion-select-option>
          </ion-select>
          <ion-input [(ngModel)]="filters.appNo" name="appNo" data-field="audit-appNo" maxlength="20"
            [label]="'audit.appNo' | t" labelPlacement="stacked" fill="outline" placeholder="AB-00001"></ion-input>
          <ion-input [(ngModel)]="filters.email" name="email" type="email" inputmode="email" data-field="audit-email" maxlength="254"
            [label]="'audit.email' | t" labelPlacement="stacked" fill="outline"></ion-input>
          <ion-input [(ngModel)]="filters.from" name="from" type="date" data-field="audit-from"
            [label]="'audit.from' | t" labelPlacement="stacked" fill="outline"></ion-input>
          <ion-input [(ngModel)]="filters.to" name="to" type="date" data-field="audit-to"
            [label]="'audit.to' | t" labelPlacement="stacked" fill="outline"></ion-input>
          <div class="buttons">
            <ion-button fill="clear" (click)="clear()" data-test="audit-clear">{{ 'audit.clear' | t }}</ion-button>
            <ion-button type="submit" data-test="audit-search">
              <ion-icon slot="start" name="search-outline" aria-hidden="true"></ion-icon>{{ 'audit.search' | t }}
            </ion-button>
          </div>
        </form>

        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }
        @if (loading() && !data()) {
          <div class="center"><ion-spinner></ion-spinner></div>
        }
        @if (data(); as d) {
          <p class="count" aria-live="polite" data-test="audit-count">
            {{ 'audit.count' | t: { n: d.total, from: d.total ? (d.page - 1) * d.pageSize + 1 : 0, to: (d.page - 1) * d.pageSize + d.items.length } }}
          </p>
          @if (!d.items.length) {
            <p class="empty">{{ 'audit.none' | t }}</p>
          }
          <ol class="log">
            @for (e of d.items; track $index) {
              <li class="surface entry" [class.notok]="e.result !== 'ok'" data-test="audit-entry">
                <button type="button" class="head" (click)="toggle($index)" [attr.aria-expanded]="open() === $index">
                  <span class="what">
                    <strong>{{ label(e.action) }}</strong>
                    @if (e.appNo) { <span class="app">{{ e.appNo }}</span> }
                    @if (e.result !== 'ok') { <span class="res">{{ ('audit.res.' + e.result) | t }}</span> }
                  </span>
                  <span class="who">{{ who(e) }} · {{ time(e.ts) }}</span>
                </button>
                @if (open() === $index) {
                  <div class="details">
                    @if (e.actorEmail) { <p>{{ e.actorEmail }} ({{ ('role.' + e.role) | t }})</p> }
                    @for (line of lines(e); track $index) {
                      <p class="mono">{{ line }}</p>
                    } @empty {
                      <p class="muted">{{ 'audit.noDetails' | t }}</p>
                    }
                  </div>
                }
              </li>
            }
          </ol>
          @if (d.total > d.pageSize) {
            <div class="pager">
              <ion-button fill="outline" [disabled]="d.page <= 1 || loading()" (click)="go(d.page - 1)" data-test="audit-prev">
                {{ 'audit.newer' | t }}
              </ion-button>
              <span>{{ 'audit.page' | t: { p: d.page, n: pages(d) } }}</span>
              <ion-button fill="outline" [disabled]="d.page >= pages(d) || loading()" (click)="go(d.page + 1)" data-test="audit-next">
                {{ 'audit.older' | t }}
              </ion-button>
            </div>
          }
        }
      </main>
    </ion-content>
  `,
  styles: `
    .filters {
      display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 10px; padding: 14px; margin-bottom: 12px;
    }
    .buttons { grid-column: 1 / -1; display: flex; justify-content: flex-end; gap: 8px; }
    .count, .empty { color: var(--ion-color-medium-shade); font-size: 0.9rem; }
    .log { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
    .entry { padding: 0; overflow: hidden; &.notok { border-left: 4px solid var(--ion-color-warning); } }
    .head {
      all: unset; box-sizing: border-box; width: 100%; padding: 12px 14px; cursor: pointer;
      display: flex; flex-direction: column; gap: 4px;
      &:focus-visible { outline: 3px solid var(--ion-color-primary); outline-offset: -3px; }
    }
    .what { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .app { font-family: monospace; font-size: 0.85rem; background: #eef4fb; padding: 1px 6px; border-radius: 6px; }
    .res { font-size: 0.8rem; color: #6b4600; background: #fdf1d8; padding: 1px 6px; border-radius: 6px; }
    .who { font-size: 0.85rem; color: var(--ion-color-medium-shade); }
    .details { padding: 0 14px 12px; border-top: 1px solid #e7e7e7; p { margin: 8px 0 0; font-size: 0.88rem; word-break: break-word; } }
    .mono { font-family: monospace; }
    .muted { color: var(--ion-color-medium-shade); }
    .pager { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 12px; }
    .error { color: var(--ion-color-danger); }
    .center { display: flex; justify-content: center; padding: 30px 0; }
  `,
})
export class AdminAuditPage implements OnInit {
  private readonly admin = inject(AdminService);
  private readonly i18n = inject(I18nService);

  filters: AuditFilters = { action: '', result: '', appNo: '', email: '', from: '', to: '' };
  readonly data = signal<AuditPage | null>(null);
  readonly actions = signal<string[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly open = signal<number | null>(null);
  private applied: AuditFilters = {};

  ngOnInit(): void {
    void this.go(1);
  }

  search(): void {
    this.applied = { ...this.filters };
    void this.go(1);
  }

  clear(): void {
    this.filters = { action: '', result: '', appNo: '', email: '', from: '', to: '' };
    this.search();
  }

  async go(page: number): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const d = await this.admin.auditLog(this.applied, page);
      this.data.set(d);
      this.actions.set(d.actions);
      this.open.set(null);
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('audit.loadError'));
    } finally {
      this.loading.set(false);
    }
  }

  toggle(i: number): void {
    this.open.set(this.open() === i ? null : i);
  }

  pages(d: AuditPage): number {
    return Math.max(1, Math.ceil(d.total / d.pageSize));
  }

  label(action: string): string {
    const key = 'audit.act.' + action;
    const t = this.i18n.t(key);
    return t === key ? actionLabel(action) : t;
  }

  who(e: AuditEntry): string {
    return e.actor || this.i18n.t('audit.system');
  }

  time(ts: string): string {
    return istText(ts);
  }

  lines(e: AuditEntry): string[] {
    return detailLines(e.details);
  }
}
