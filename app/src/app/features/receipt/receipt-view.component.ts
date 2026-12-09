import { Component, effect, inject, input, signal } from '@angular/core';
import { IonButton, IonIcon, IonSpinner, ToastController } from '@ionic/angular/standalone';

import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { Receipt } from './receipt';
import { receiptPdf } from './receipt-pdf';

/**
 * Draws a receipt (approval, lift permit or maintenance) with Download PDF
 * and Print. `pdfReceipt` is the same receipt with "Rs." instead of ₹,
 * because the PDF font has no ₹ sign.
 */
@Component({
  selector: 'app-receipt-view',
  imports: [IonButton, IonIcon, IonSpinner, TranslatePipe],
  templateUrl: './receipt-view.component.html',
  styleUrl: './receipt-view.component.scss',
})
export class ReceiptViewComponent {
  private readonly i18n = inject(I18nService);
  private readonly toasts = inject(ToastController);

  readonly receipt = input.required<Receipt>();
  readonly pdfReceipt = input<Receipt | null>(null);
  readonly downloading = signal(false);
  readonly qrDataUrl = signal<string | null>(null);

  constructor() {
    effect(() => {
      const text = this.receipt().qrText;
      this.qrDataUrl.set(null);
      if (text) void this.makeQr(text);
    });
  }

  private async makeQr(text: string): Promise<void> {
    const QRCode = await import('qrcode');
    const url = await QRCode.toDataURL(text, { errorCorrectionLevel: 'M', margin: 1, width: 360 });
    if (this.receipt().qrText === text) this.qrDataUrl.set(url);
  }

  async download(): Promise<void> {
    if (this.downloading()) return;
    this.downloading.set(true);
    try {
      const r = this.pdfReceipt() ?? this.receipt();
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
