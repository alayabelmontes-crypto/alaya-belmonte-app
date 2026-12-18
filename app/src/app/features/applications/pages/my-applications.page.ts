import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonRefresher,
  IonRefresherContent,
  IonSpinner,
  IonTitle,
  IonToolbar,
  RefresherCustomEvent,
  ViewWillEnter,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../../core/api/api.service';
import { TranslatePipe } from '../../../core/i18n/translate.pipe';
import { ApplicationSummary, mainStatus } from '../application.model';
import { ApplicationsService } from '../applications.service';
import { StatusChipComponent } from '../components/status-chip.component';
import { formType } from '../form-config';
import { AppReceiptDownloadService } from '../../receipt/app-receipt-download.service';

@Component({
  selector: 'app-my-applications',
  imports: [
    DatePipe,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonRefresher,
    IonRefresherContent,
    IonList,
    IonItem,
    IonLabel,
    IonIcon,
    IonSpinner,
    IonButton,
    StatusChipComponent,
    TranslatePipe,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ 'nav.myApplications' | t }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)">
        <ion-refresher-content></ion-refresher-content>
      </ion-refresher>
      <main class="page-narrow">
        @if (loading() && items().length === 0) {
          <div class="center"><ion-spinner name="crescent"></ion-spinner></div>
        } @else if (error()) {
          <div class="center">
            <p class="error" role="alert">{{ error() }}</p>
            <ion-button (click)="load()">{{ 'common.retry' | t }}</ion-button>
          </div>
        } @else if (items().length === 0) {
          <div class="center">
            <p>{{ 'my.none' | t }}</p>
            <ion-button routerLink="/home">{{ 'my.apply' | t }}</ion-button>
          </div>
        } @else {
          <ion-list>
            @for (a of items(); track a.appNo) {
              <ion-item [routerLink]="['/applications', a.appNo]" [detail]="true">
                <ion-icon slot="start" [name]="icon(a.type)" color="primary" aria-hidden="true"></ion-icon>
                <ion-label>
                  <h2>{{ typeLabel(a.type) }}</h2>
                  <p>{{ a.appNo }} · {{ a.createdAt | date: 'd MMM y' }}</p>
                  <app-status-chip [status]="status(a)"></app-status-chip>
                  @if (a.permitStatus === 'Active') {
                    <app-status-chip [status]="'Active'" prefix="app.permit" [outline]="true"></app-status-chip>
                  }
                </ion-label>
                @if (hasLetter(a)) {
                  <ion-button slot="end" size="small" (click)="download($event, a)" [disabled]="!!letters.busy()" data-test="my-download">
                    @if (letters.busy() === a.appNo) {
                      <ion-spinner slot="start" name="crescent"></ion-spinner>
                    } @else {
                      <ion-icon slot="start" name="download-outline" aria-hidden="true"></ion-icon>
                    }
                    {{ 'my.download' | t }}
                  </ion-button>
                }
              </ion-item>
            }
          </ion-list>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .center { display: flex; flex-direction: column; align-items: center; padding: 48px 16px; text-align: center; }
    .error { color: var(--ion-color-danger); }
    h2 { font-weight: 600; }
  `,
})
export class MyApplicationsPage implements ViewWillEnter {
  private readonly apps = inject(ApplicationsService);
  readonly letters = inject(AppReceiptDownloadService);
  readonly items = signal<ApplicationSummary[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  ionViewWillEnter(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    // The list seen before in this sign-in shows at once; the fresh one replaces it.
    const last = this.apps.peekMine();
    if (last) this.items.set(last);
    try {
      this.items.set(await this.apps.mine());
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : 'Could not load your applications.');
    } finally {
      this.loading.set(false);
    }
  }

  async refresh(event: RefresherCustomEvent): Promise<void> {
    await this.load();
    await event.target.complete();
  }

  typeLabel(type: string): string {
    return formType(type)?.label ?? type;
  }

  icon(type: string): string {
    return formType(type)?.icon ?? 'document-text-outline';
  }

  /** Approved, and the type has a permission letter / receipt. */
  hasLetter(a: ApplicationSummary): boolean {
    return a.finalStatus === 'Approved' && !!formType(a.type)?.receipt;
  }

  download(event: Event, a: ApplicationSummary): void {
    event.preventDefault();
    event.stopPropagation();
    void this.letters.download(a.appNo);
  }

  status(a: ApplicationSummary): string {
    return mainStatus(a);
  }
}
