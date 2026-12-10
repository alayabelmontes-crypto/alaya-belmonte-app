import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonRefresher,
  IonRefresherContent,
  IonSpinner,
  IonTitle,
  IonToolbar,
  RefresherCustomEvent,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { CheckLevel, IntegrityResult, SystemStatus, bytesText, istText, statusChecks } from './admin.model';
import { AdminService } from './admin.service';

const ICONS: Record<CheckLevel, string> = { ok: 'checkmark-circle-outline', warn: 'warning-outline', bad: 'close-circle-outline' };

/** Admin: backend health at a glance, plus an on-demand integrity check of every row. */
@Component({
  selector: 'app-admin-system',
  imports: [
    RouterLink,
    IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonButton, IonIcon,
    IonRefresher, IonRefresherContent, IonSpinner,
    TranslatePipe,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/admin"></ion-back-button></ion-buttons>
        <ion-title>{{ 'sys.title' | t }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)">
        <ion-refresher-content></ion-refresher-content>
      </ion-refresher>
      <main class="page-narrow wrap">
        @if (error()) {
          <div class="center">
            <p class="error" role="alert">{{ error() }}</p>
            <ion-button (click)="load()">{{ 'common.retry' | t }}</ion-button>
          </div>
        } @else if (!status()) {
          <div class="center"><ion-spinner></ion-spinner></div>
        }
        @if (status(); as s) {
          <section class="surface card">
            <h2><ion-icon name="pulse-outline" aria-hidden="true"></ion-icon>{{ 'sys.checks' | t }}</h2>
            <ul class="checks">
              @for (c of checks(); track c.id) {
                <li [class]="c.level" [attr.data-check]="c.id">
                  <ion-icon [name]="icon(c.level)" aria-hidden="true"></ion-icon>
                  <span class="sr-only">{{ ('sys.level.' + c.level) | t }}:</span>
                  <span>{{ c.key | t: (c.params || {}) }}</span>
                </li>
              }
            </ul>
            <p class="hint">{{ 'sys.checkedAt' | t: { time: time(s.checkedAt) } }}</p>
          </section>

          <section class="surface card">
            <h2><ion-icon name="server-outline" aria-hidden="true"></ion-icon>{{ 'sys.data' | t }}</h2>
            <dl class="facts">
              <div><dt>{{ 'sys.users' | t }}</dt><dd>{{ s.users.total }}</dd></div>
              <div><dt>{{ 'sys.documents' | t }}</dt><dd>{{ s.drive.documents }} ({{ bytes(s.drive.bytes) }})</dd></div>
              <div><dt>{{ 'sys.auditEntries' | t }}</dt><dd>{{ s.audit.entries }}</dd></div>
              <div><dt>{{ 'sys.retentionDays' | t }}</dt><dd>{{ s.retention.days }}</dd></div>
              @if (s.keys.backupShownAt) {
                <div><dt>{{ 'sys.keyBackupAt' | t }}</dt><dd>{{ time(s.keys.backupShownAt) }}</dd></div>
              }
            </dl>
            <table class="tabs">
              <caption>{{ 'sys.tabsCaption' | t }}</caption>
              <thead><tr><th scope="col">{{ 'sys.tab' | t }}</th><th scope="col" class="num">{{ 'sys.rows' | t }}</th><th scope="col">{{ 'sys.state' | t }}</th></tr></thead>
              <tbody>
                @for (t of s.spreadsheet.tabs; track t.name) {
                  <tr><td>{{ t.name }}</td><td class="num">{{ t.rows }}</td><td [class.bad]="!t.ok">{{ t.missing ? ('sys.tabMissing' | t) : t.ok ? ('sys.tabOk' | t) : t.problem }}</td></tr>
                }
              </tbody>
            </table>
          </section>
        }

        <section class="surface card">
          <h2><ion-icon name="shield-checkmark-outline" aria-hidden="true"></ion-icon>{{ 'sys.integrity' | t }}</h2>
          <p>{{ 'sys.integrityIntro' | t }}</p>
          <ion-button (click)="scan()" [disabled]="scanning()" data-test="integrity-scan">
            @if (scanning()) { <ion-spinner name="crescent" slot="start"></ion-spinner> }
            {{ 'sys.scan' | t }}
          </ion-button>
          @if (scanError()) {
            <p class="error" role="alert">{{ scanError() }}</p>
          }
          @if (result(); as r) {
            <div role="status" data-test="integrity-result">
              @if (!r.failed.length) {
                <p class="okText">{{ 'sys.scanOk' | t: { n: r.checked } }}</p>
              } @else {
                <p class="error">{{ 'sys.scanBad' | t: { n: r.failed.length, total: r.checked } }}</p>
                <ul class="failed">
                  @for (f of r.failed; track f.tab + f.row) {
                    <li>{{ 'sys.failedRow' | t: { tab: f.tab, row: f.row } }}@if (f.id) { · {{ f.id }} }</li>
                  }
                </ul>
                <p class="hint">{{ 'sys.scanHelp' | t }}</p>
              }
            </div>
          }
        </section>
        <a routerLink="/admin/audit" class="link">{{ 'sys.openAudit' | t }}</a>
      </main>
    </ion-content>
  `,
  styles: `
    .wrap { display: flex; flex-direction: column; gap: 14px; }
    .card { padding: 18px; }
    h2 { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; font-size: 1.1rem; color: var(--ion-color-primary); }
    .checks { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
    .checks li { display: flex; gap: 10px; align-items: flex-start; line-height: 1.4;
      ion-icon { font-size: 1.3rem; flex: none; }
      &.ok ion-icon { color: var(--ion-color-success-shade); }
      &.warn ion-icon { color: #b07800; }
      &.bad { font-weight: 600; ion-icon { color: var(--ion-color-danger); } }
    }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .hint { font-size: 0.85rem; color: var(--ion-color-medium-shade); margin: 10px 0 0; }
    .facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 10px; margin: 0 0 14px;
      div { background: #f5f8fc; border-radius: 10px; padding: 10px; }
      dt { font-size: 0.8rem; color: #666; } dd { margin: 2px 0 0; font-weight: 700; color: #191919; }
    }
    table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
    caption { text-align: left; font-weight: 600; padding-bottom: 6px; }
    th, td { text-align: left; padding: 6px 4px; border-bottom: 1px solid #e7e7e7; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    td.bad { color: var(--ion-color-danger); font-weight: 600; }
    .okText { color: var(--ion-color-success-shade); font-weight: 600; }
    .error { color: var(--ion-color-danger); }
    .failed { margin: 6px 0; padding-left: 20px; font-family: monospace; }
    .link { align-self: flex-start; }
    .center { display: flex; flex-direction: column; align-items: center; padding: 30px 0; }
  `,
})
export class AdminSystemPage implements OnInit {
  private readonly admin = inject(AdminService);
  private readonly i18n = inject(I18nService);

  readonly status = signal<SystemStatus | null>(null);
  readonly error = signal<string | null>(null);
  readonly checks = computed(() => {
    const s = this.status();
    return s ? statusChecks(s) : [];
  });
  readonly scanning = signal(false);
  readonly scanError = signal<string | null>(null);
  readonly result = signal<IntegrityResult | null>(null);

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.error.set(null);
    try {
      this.status.set(await this.admin.status());
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('sys.loadError'));
    }
  }

  async refresh(event: RefresherCustomEvent): Promise<void> {
    await this.load();
    await event.target.complete();
  }

  async scan(): Promise<void> {
    this.scanning.set(true);
    this.scanError.set(null);
    try {
      this.result.set(await this.admin.integrityScan());
    } catch (err) {
      this.scanError.set(err instanceof ApiRequestError ? err.message : this.i18n.t('sys.scanError'));
    } finally {
      this.scanning.set(false);
    }
  }

  icon(level: CheckLevel): string {
    return ICONS[level];
  }

  time(iso: string): string {
    return istText(iso);
  }

  bytes(n: number): string {
    return bytesText(n);
  }
}
