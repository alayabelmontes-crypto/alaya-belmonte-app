import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonHeader, IonIcon, IonRefresher, IonRefresherContent, IonTitle, IonToolbar, RefresherCustomEvent } from '@ionic/angular/standalone';

import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { SystemStatus, statusChecks } from './admin.model';
import { AdminService } from './admin.service';

interface HubLink {
  path: string;
  icon: string;
  title: string;
  body: string;
  test: string;
}

/** Admin home: one place for users, settings, audit log, system health and backup. */
@Component({
  selector: 'app-admin-hub',
  imports: [RouterLink, IonHeader, IonToolbar, IonTitle, IonContent, IonIcon, IonRefresher, IonRefresherContent, TranslatePipe],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ 'admin.hub.title' | t }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)">
        <ion-refresher-content></ion-refresher-content>
      </ion-refresher>
      <main class="page-narrow">
        @if (status(); as s) {
          <a class="surface banner" [class.bad]="problems() > 0" routerLink="/admin/system" data-test="hub-health">
            <ion-icon [name]="problems() ? 'warning-outline' : 'checkmark-circle-outline'" aria-hidden="true"></ion-icon>
            <span>
              @if (problems()) {
                {{ 'admin.hub.problems' | t: { n: problems() } }}
              } @else {
                {{ 'admin.hub.healthy' | t }}
              }
            </span>
            <ion-icon name="chevron-forward-outline" aria-hidden="true"></ion-icon>
          </a>
        }
        <nav class="grid" [attr.aria-label]="'admin.hub.title' | t">
          @for (l of links; track l.path) {
            <a class="surface tile" [routerLink]="l.path" [attr.data-test]="l.test">
              <ion-icon [name]="l.icon" aria-hidden="true"></ion-icon>
              <span class="t">
                {{ l.title | t }}
                @if (l.path === '/admin/users' && pending() > 0) {
                  <span class="badge" data-test="hub-pending">{{ pending() }}</span>
                }
              </span>
              <span class="b">{{ l.body | t }}</span>
            </a>
          }
        </nav>
      </main>
    </ion-content>
  `,
  styles: `
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px; }
    a { color: inherit; text-decoration: none; }
    .tile {
      display: flex; flex-direction: column; gap: 4px; padding: 16px; min-height: 112px;
      ion-icon { font-size: 1.6rem; color: var(--ion-color-primary); }
      &:focus-visible { outline: 3px solid var(--ion-color-primary); outline-offset: 2px; }
    }
    .t { font-weight: 700; display: flex; align-items: center; gap: 8px; }
    .b { font-size: 0.88rem; color: var(--ion-color-medium-shade); }
    .badge { background: var(--ion-color-danger); color: #fff; border-radius: 10px; padding: 0 8px; font-size: 0.8rem; }
    .banner {
      display: flex; align-items: center; gap: 10px; padding: 12px 14px; margin-bottom: 14px;
      color: var(--ion-color-success-shade); font-weight: 600;
      span { flex: 1; }
      &.bad { color: #6b4600; background: #fdf1d8; }
    }
  `,
})
export class AdminHubPage implements OnInit {
  private readonly admin = inject(AdminService);

  readonly links: HubLink[] = [
    { path: '/admin/users', icon: 'people-outline', title: 'admin.hub.users', body: 'admin.hub.usersBody', test: 'hub-users' },
    { path: '/admin/settings', icon: 'settings-outline', title: 'admin.hub.settings', body: 'admin.hub.settingsBody', test: 'hub-settings' },
    { path: '/admin/audit', icon: 'list-outline', title: 'admin.hub.audit', body: 'admin.hub.auditBody', test: 'hub-audit' },
    { path: '/admin/system', icon: 'pulse-outline', title: 'admin.hub.system', body: 'admin.hub.systemBody', test: 'hub-system' },
    { path: '/admin/backup', icon: 'archive-outline', title: 'admin.hub.backup', body: 'admin.hub.backupBody', test: 'hub-backup' },
    { path: '/admin/migration', icon: 'cloud-upload-outline', title: 'admin.hub.migration', body: 'admin.hub.migrationBody', test: 'hub-migration' },
  ];

  readonly status = signal<SystemStatus | null>(null);
  readonly pending = computed(() => this.status()?.users.pending ?? 0);
  readonly problems = computed(() => {
    const s = this.status();
    return s ? statusChecks(s).filter((c) => c.level === 'bad').length : 0;
  });

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    try {
      this.status.set(await this.admin.status());
    } catch (err) {
      // The links still work; the health line is only a summary.
      console.error(err);
    }
  }

  async refresh(event: RefresherCustomEvent): Promise<void> {
    await this.load();
    await event.target.complete();
  }
}
