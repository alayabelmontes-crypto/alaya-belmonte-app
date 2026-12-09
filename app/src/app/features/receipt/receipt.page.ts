import { Component, computed, inject, input, signal } from '@angular/core';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ViewWillEnter,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { ApplicationDetail } from '../applications/application.model';
import { ApplicationsService } from '../applications/applications.service';
import { appOrigin, buildReceipt } from './receipt';
import { ReceiptViewComponent } from './receipt-view.component';

/**
 * Approval receipt (and lift permit with QR code) of an approved application:
 * shown on screen, downloaded as a PDF or printed. Only the applicant and the
 * committee can open it (the server checks).
 */
@Component({
  selector: 'app-receipt',
  imports: [
    IonHeader,
    IonToolbar,
    IonButtons,
    IonBackButton,
    IonTitle,
    IonContent,
    IonButton,
    IonIcon,
    IonSpinner,
    TranslatePipe,
    ReceiptViewComponent,
  ],
  templateUrl: './receipt.page.html',
  styleUrl: './receipt.page.scss',
})
export class ReceiptPage implements ViewWillEnter {
  private readonly apps = inject(ApplicationsService);
  private readonly i18n = inject(I18nService);

  /** Route parameter :appNo. */
  readonly appNo = input.required<string>();
  readonly app = signal<ApplicationDetail | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  private readonly t = (key: string, params?: Record<string, string | number>) => this.i18n.t(key, params);
  readonly receipt = computed(() => {
    const a = this.app();
    return a ? buildReceipt(a, this.t, appOrigin()) : null;
  });
  readonly pdfReceipt = computed(() => {
    const a = this.app();
    return a ? buildReceipt(a, this.t, appOrigin(), 'Rs. ') : null;
  });

  ionViewWillEnter(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.app.set(await this.apps.get(this.appNo()));
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    } finally {
      this.loading.set(false);
    }
  }
}
