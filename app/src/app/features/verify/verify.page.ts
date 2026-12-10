import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  IonBackButton,
  IonButton,
  IonButtons,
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
import { formType } from '../applications/form-config';
import { monthsSummary } from '../dues/dues.model';
import { formatDate, formatDateTime, formatRupees, permitCodeFrom } from '../receipt/receipt';
import { QrScanner } from '../scan/qr-scanner';
import { DocCheck, VerifyService, typedRef } from './verify.service';

interface Line {
  label: string;
  value: string;
}

/**
 * Chairman / secretary: check that a maintenance receipt, an approval letter
 * or a lift permit is genuine. Scan its QR code (or type the number); the
 * server answers with what its records say now.
 */
@Component({
  selector: 'app-verify',
  imports: [FormsModule, IonHeader, IonToolbar, IonButtons, IonBackButton, IonTitle, IonContent, IonButton, IonIcon, IonInput, IonSpinner, TranslatePipe],
  templateUrl: './verify.page.html',
  styleUrls: ['../scan/scan.page.scss', './verify.page.scss'],
})
export class VerifyPage implements ViewWillEnter, ViewWillLeave {
  private readonly verifier = inject(VerifyService);
  private readonly i18n = inject(I18nService);
  private readonly route = inject(ActivatedRoute);
  private readonly scanner = new QrScanner();
  private readonly t = (key: string, params?: Record<string, string | number>) => this.i18n.t(key, params);

  readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');
  readonly scanning = signal(false);
  readonly checking = signal(false);
  readonly result = signal<DocCheck | null>(null);
  readonly error = signal<string | null>(null);
  readonly cameraSupported = QrScanner.isSupported();
  typed = '';

  readonly tone = computed(() => {
    switch (this.result()?.result) {
      case 'valid':
        return 'ok';
      case 'notYet':
      case 'expired':
      case 'pending':
      case 'notApproved':
        return 'warn';
      default:
        return 'bad';
    }
  });

  /** Heading: what kind of document it is. */
  readonly kindLabel = computed(() => {
    const r = this.result();
    if (!r) return '';
    if (r.kind === 'dues') return this.t('verify.kind.dues');
    if (r.kind === 'permit') return this.t('verify.kind.permit');
    return r.type ? (formType(r.type)?.label ?? r.type) : this.t('verify.kind.application');
  });

  readonly ref = computed(() => this.result()?.ref ?? this.result()?.appNo ?? '');

  /** Details from the server records, by kind. */
  readonly lines = computed<Line[]>(() => {
    const r = this.result();
    if (!r || !r.flatNo) return [];
    const t = this.t;
    const out: Line[] = [];
    const add = (labelKey: string, value: string | null | undefined) => {
      if (value) out.push({ label: t(labelKey), value });
    };
    if (r.kind === 'dues') {
      add('dues.year', r.fy);
      add('dues.plan', r.plan ? t('dues.planName.' + r.plan) : '');
      add('dues.forMonths', r.months && r.fy ? monthsSummary(r.months, r.fy, t) : '');
      add('dues.amount', r.amount != null ? formatRupees(r.amount) : '');
      add('dues.lateFee', r.lateFee ? formatRupees(r.lateFee) : '');
      add('receipt.mode', r.mode);
      add('receipt.receivedOn', r.receivedOn ? formatDate(r.receivedOn) : '');
      add('verify.confirmedBy', r.reviewedByRole ? t('role.' + r.reviewedByRole) : '');
    } else if (r.kind === 'permit') {
      add('scan.date', r.date ? formatDate(r.date) : '');
      add('scan.slot', r.timeSlot);
      add('scan.direction', r.direction ? t('scan.moving.' + r.direction) : '');
      add('scan.items', r.items);
    } else {
      add('receipt.applicant', r.name);
      add('verify.status', r.status ? t('status.' + r.status) : '');
      add('verify.submittedOn', r.submittedOn ? formatDate(r.submittedOn) : '');
      add('receipt.approvedOn', r.approvedAt ? formatDateTime(r.approvedAt) : '');
      add('verify.decidedBy', r.decidedByRole ? t('role.' + r.decidedByRole) : '');
      add('verify.payment', r.amount ? formatRupees(r.amount) : r.paymentStatus && r.paymentStatus !== 'Not Required' ? t('status.' + r.paymentStatus) : '');
      add('verify.permit', r.permitStatus && r.permitStatus !== 'None' ? t('status.' + r.permitStatus) : '');
    }
    return out;
  });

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
      this.error.set(this.t('verify.cameraError'));
    }
  }

  stopScan(): void {
    this.scanner.stop();
    this.scanning.set(false);
  }

  async checkTyped(): Promise<void> {
    if (!this.typed.trim()) return;
    await this.check(typedRef(this.typed));
  }

  async check(text: string): Promise<void> {
    this.checking.set(true);
    this.error.set(null);
    this.result.set(null);
    try {
      this.result.set(await this.verifier.verify(permitCodeFrom(text)));
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.t('error.generic'));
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
