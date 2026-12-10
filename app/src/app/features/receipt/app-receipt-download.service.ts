import { Injectable, inject, signal } from '@angular/core';
import { ToastController } from '@ionic/angular/standalone';

import { I18nService } from '../../core/i18n/i18n.service';
import { ApplicationDetail } from '../applications/application.model';
import { ApplicationsService } from '../applications/applications.service';
import { appOrigin, buildReceipt } from './receipt';
import { receiptPdf } from './receipt-pdf';

/**
 * One-tap PDF of an approved application's permission letter (lift permit
 * with its QR code, work permission, sticker or rent approval), like a
 * maintenance receipt. Takes the details when the caller has them, or loads them.
 */
@Injectable({ providedIn: 'root' })
export class AppReceiptDownloadService {
  private readonly apps = inject(ApplicationsService);
  private readonly i18n = inject(I18nService);
  private readonly toasts = inject(ToastController);

  /** Application number being downloaded (for a spinner on its button). */
  readonly busy = signal<string | null>(null);

  async download(appOrDetail: string | ApplicationDetail): Promise<void> {
    const appNo = typeof appOrDetail === 'string' ? appOrDetail : appOrDetail.appNo;
    if (this.busy()) return;
    this.busy.set(appNo);
    try {
      const app = typeof appOrDetail === 'string' ? await this.apps.get(appOrDetail) : appOrDetail;
      const t = (key: string, params?: Record<string, string | number>) => this.i18n.t(key, params);
      // The PDF font has no ₹ sign.
      const r = buildReceipt(app, t, appOrigin(), 'Rs. ');
      if (!r) throw new Error('not approved');
      let qr: string | null = null;
      if (r.qrText) {
        const QRCode = await import('qrcode');
        qr = await QRCode.toDataURL(r.qrText, { errorCorrectionLevel: 'M', margin: 1, width: 360 });
      }
      const blob = await receiptPdf(r, qr, this.i18n.t('receipt.generated'));
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = r.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      await this.toast(this.i18n.t('receipt.downloaded', { file: r.fileName }), 'success');
    } catch (err) {
      console.error(err);
      await this.toast(this.i18n.t('receipt.pdfFailed'), 'danger');
    } finally {
      this.busy.set(null);
    }
  }

  private async toast(message: string, color: string): Promise<void> {
    const t = await this.toasts.create({ message, color, duration: 3000, position: 'top' });
    await t.present();
  }
}
