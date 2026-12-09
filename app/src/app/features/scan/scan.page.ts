import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ViewWillEnter,
  ViewWillLeave,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { PermitCheck } from '../applications/application.model';
import { formatDate, permitCodeFrom } from '../receipt/receipt';
import { PermitService } from './permit.service';
import { QrScanner } from './qr-scanner';

/**
 * Security: check a lift permit. Scan the QR code on the resident's permit
 * (phone screen or printout) or type the application number. The server
 * answers whether it is valid today, with the flat and shifting details only.
 */
@Component({
  selector: 'app-scan',
  imports: [FormsModule, IonHeader, IonToolbar, IonTitle, IonContent, IonButton, IonIcon, IonInput, IonSpinner, TranslatePipe],
  templateUrl: './scan.page.html',
  styleUrl: './scan.page.scss',
})
export class ScanPage implements ViewWillEnter, ViewWillLeave {
  private readonly permits = inject(PermitService);
  private readonly i18n = inject(I18nService);
  private readonly route = inject(ActivatedRoute);
  private readonly scanner = new QrScanner();

  readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');
  readonly scanning = signal(false);
  readonly checking = signal(false);
  readonly result = signal<PermitCheck | null>(null);
  readonly error = signal<string | null>(null);
  readonly cameraSupported = QrScanner.isSupported();
  typed = '';

  readonly tone = computed(() => {
    switch (this.result()?.result) {
      case 'valid':
        return 'ok';
      case 'notYet':
      case 'expired':
        return 'warn';
      default:
        return 'bad';
    }
  });
  readonly dateText = computed(() => formatDate(this.result()?.date ?? ''));

  ionViewWillEnter(): void {
    const code = this.route.snapshot.queryParamMap.get('code');
    if (code) void this.check(code);
  }

  ionViewWillLeave(): void {
    this.stopScan();
  }

  async startScan(): Promise<void> {
    this.error.set(null);
    this.result.set(null);
    this.scanning.set(true);
    await new Promise((r) => setTimeout(r));
    const video = this.video()?.nativeElement;
    if (!video) return;
    try {
      await this.scanner.start(video, (text) => {
        this.scanning.set(false);
        void this.check(text);
      });
    } catch (err) {
      console.error(err);
      this.scanning.set(false);
      this.error.set(this.i18n.t('scan.cameraError'));
    }
  }

  stopScan(): void {
    this.scanner.stop();
    this.scanning.set(false);
  }

  async checkTyped(): Promise<void> {
    const value = this.typed.trim();
    if (!value) return;
    await this.check(/^\d{1,5}$/.test(value) ? 'AB-' + value.padStart(5, '0') : value);
  }

  async check(text: string): Promise<void> {
    this.checking.set(true);
    this.error.set(null);
    this.result.set(null);
    try {
      this.result.set(await this.permits.verify(permitCodeFrom(text)));
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    } finally {
      this.checking.set(false);
    }
  }

  reset(): void {
    this.result.set(null);
    this.error.set(null);
    this.typed = '';
  }
}
