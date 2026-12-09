import { Component, computed, effect, inject, input, signal } from '@angular/core';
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
  ToastController,
  ViewWillEnter,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { ApplicationDetail } from '../applications/application.model';
import { ApplicationsService } from '../applications/applications.service';
import { appOrigin, buildReceipt } from './receipt';
import { receiptPdf } from './receipt-pdf';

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
  ],
  templateUrl: './receipt.page.html',
  styleUrl: './receipt.page.scss',
})
export class ReceiptPage implements ViewWillEnter {
  private readonly apps = inject(ApplicationsService);
  private readonly i18n = inject(I18nService);
  private readonly toasts = inject(ToastController);

  /** Route parameter :appNo. */
  readonly appNo = input.required<string>();
  readonly app = signal<ApplicationDetail | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly downloading = signal(false);
  readonly qrDataUrl = signal<string | null>(null);

  private readonly t = (key: string, params?: Record<string, string | number>) => this.i18n.t(key, params);
  readonly receipt = computed(() => {
    const a = this.app();
    return a ? buildReceipt(a, this.t, appOrigin()) : null;
  });

  constructor() {
    effect(() => {
      const text = this.receipt()?.qrText ?? null;
      this.qrDataUrl.set(null);
      if (text) void this.makeQr(text);
    });
  }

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

  private async makeQr(text: string): Promise<void> {
    const QRCode = await import('qrcode');
    const url = await QRCode.toDataURL(text, { errorCorrectionLevel: 'M', margin: 1, width: 360 });
    if (this.receipt()?.qrText === text) this.qrDataUrl.set(url);
  }

  async download(): Promise<void> {
    const a = this.app();
    if (!a || this.downloading()) return;
    this.downloading.set(true);
    try {
      // The PDF font has no ₹ sign, so the PDF says "Rs.".
      const r = buildReceipt(a, this.t, appOrigin(), 'Rs. ');
      if (!r) return;
      const blob = await receiptPdf(r, this.qrDataUrl(), this.i18n.t('receipt.generated'));
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = r.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (err) {
      console.error(err);
      const t = await this.toasts.create({ message: this.i18n.t('receipt.pdfFailed'), color: 'danger', duration: 3000, position: 'top' });
      await t.present();
    } finally {
      this.downloading.set(false);
    }
  }

  print(): void {
    window.print();
  }
}
