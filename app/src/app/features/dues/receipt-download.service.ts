import { Injectable, inject, signal } from '@angular/core';
import { ToastController } from '@ionic/angular/standalone';

import { I18nService } from '../../core/i18n/i18n.service';
import { SOCIETY } from '../../core/society/society';
import { appOrigin } from '../receipt/receipt';
import { receiptPdf } from '../receipt/receipt-pdf';
import { DuesPayment, buildDuesReceipt } from './dues.model';

/** One-tap PDF download of a maintenance receipt, from any list or card. */
@Injectable({ providedIn: 'root' })
export class ReceiptDownloadService {
  private readonly i18n = inject(I18nService);
  private readonly toasts = inject(ToastController);

  /** Payment id being downloaded right now (for a spinner on its button). */
  readonly busy = signal<string | null>(null);

  async download(p: DuesPayment): Promise<void> {
    if (this.busy() || p.status !== 'Active') return;
    this.busy.set(p.paymentId);
    try {
      const t = (key: string, params?: Record<string, string | number>) => this.i18n.t(key, params);
      const r = buildDuesReceipt(p, t, SOCIETY.name, 'Rs. ', appOrigin());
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
