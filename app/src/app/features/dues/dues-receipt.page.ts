import { Component, computed, inject, input, signal } from '@angular/core';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ViewWillEnter,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { COMMITTEE_ROLES } from '../../core/models/role';
import { SessionStore } from '../../core/session/session.store';
import { SOCIETY } from '../../core/society/society';
import { appOrigin } from '../receipt/receipt';
import { ReceiptViewComponent } from '../receipt/receipt-view.component';
import { DuesPayment, buildDuesReceipt } from './dues.model';
import { DuesService } from './dues.service';

/** Receipt of a maintenance payment: on screen, PDF or print. */
@Component({
  selector: 'app-dues-receipt',
  imports: [IonHeader, IonToolbar, IonButtons, IonBackButton, IonTitle, IonContent, IonButton, IonSpinner, TranslatePipe, ReceiptViewComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button [defaultHref]="backHref()"></ion-back-button>
        </ion-buttons>
        <ion-title>{{ 'dues.receiptTitle' | t }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      @if (error()) {
        <div class="center">
          <p class="error" role="alert">{{ error() }}</p>
          <ion-button (click)="load()">{{ 'common.retry' | t }}</ion-button>
        </div>
      } @else if (receipt(); as r) {
        <app-receipt-view [receipt]="r" [pdfReceipt]="pdfReceipt()"></app-receipt-view>
      } @else {
        <div class="center"><ion-spinner name="crescent"></ion-spinner></div>
      }
    </ion-content>
  `,
  styles: `
    .center { display: flex; flex-direction: column; align-items: center; padding: 24px; text-align: center; }
    .error { color: var(--ion-color-danger); }
  `,
})
export class DuesReceiptPage implements ViewWillEnter {
  private readonly dues = inject(DuesService);
  private readonly i18n = inject(I18nService);
  private readonly session = inject(SessionStore);

  /** Route parameter :paymentId. */
  readonly paymentId = input.required<string>();
  readonly payment = signal<DuesPayment | null>(null);
  readonly error = signal<string | null>(null);

  private readonly t = (key: string, params?: Record<string, string | number>) => this.i18n.t(key, params);
  readonly receipt = computed(() => {
    const p = this.payment();
    return p ? buildDuesReceipt(p, this.t, SOCIETY.name, '₹', appOrigin()) : null;
  });
  readonly pdfReceipt = computed(() => {
    const p = this.payment();
    return p ? buildDuesReceipt(p, this.t, SOCIETY.name, 'Rs. ', appOrigin()) : null;
  });

  ionViewWillEnter(): void {
    void this.load();
  }

  backHref(): string {
    const p = this.payment();
    if (COMMITTEE_ROLES.includes(this.session.role() ?? 'resident')) {
      return p ? `/dues/flat/${p.flatNo}` : '/dues';
    }
    return '/my-dues';
  }

  async load(): Promise<void> {
    this.error.set(null);
    try {
      this.payment.set(await this.dues.payment(this.paymentId()));
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    }
  }
}
