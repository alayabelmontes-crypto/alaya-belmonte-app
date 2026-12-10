import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonIcon, IonInput, IonNote, IonSpinner } from '@ionic/angular/standalone';
import QRCode from 'qrcode';

import { I18nService } from '../../../core/i18n/i18n.service';
import { TranslatePipe } from '../../../core/i18n/translate.pipe';
import { InputMaskDirective } from '../../../shared/input-mask.directive';
import { RupeesPipe } from '../../../shared/rupees.pipe';
import { RESIDENT_PAY_MODES, ResidentPayMode, UpiPayee, upiLink } from '../../dues/dues.model';
import { PreparedFile } from '../application.model';
import { FilePrepError, prepareFile } from '../file-prep';

/** What the resident paid, as sent with the application. */
export interface AppPaymentValue {
  mode: ResidentPayMode;
  reference: string;
  paidOn: string;
  proof: PreparedFile | null;
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Pay a fee with an application, like a maintenance payment: UPI QR / app
 * link for the amount, then how it was paid, the reference, the date and an
 * optional screenshot. The parent calls check() before sending and value()
 * to read it. Optional fees (vehicle sticker) start folded: "I have paid".
 */
@Component({
  selector: 'app-app-payment',
  standalone: true,
  imports: [FormsModule, IonButton, IonIcon, IonInput, IonNote, IonSpinner, InputMaskDirective, RupeesPipe, TranslatePipe],
  template: `
    <section class="pay surface" data-test="app-payment">
      <h2>
        <ion-icon name="cash-outline" aria-hidden="true"></ion-icon>
        {{ 'appPay.title' | t: { label: label() } }}
        @if (amount(); as a) {
          <strong class="amt">{{ a | rupees }}</strong>
        }
      </h2>
      @if (optional() && !open()) {
        <p class="muted">{{ 'appPay.optionalHelp' | t: { label: label() } }}</p>
        <ion-button fill="outline" size="small" (click)="open.set(true)" data-test="app-pay-open">
          <ion-icon slot="start" name="add-outline" aria-hidden="true"></ion-icon>{{ 'appPay.addPaid' | t }}
        </ion-button>
      } @else {
        @if (upi(); as u) {
          <div class="upi">
            @if (qr(); as q) {
              <img class="qr" [src]="q" [alt]="'pay.qrAlt' | t: { amount: (amount() ?? 0 | rupees) }" width="170" height="170" />
            }
            <div class="upi-side">
              <p class="payee"><strong>{{ u.name }}</strong><br />{{ u.id }}</p>
              @if (link(); as l) {
                <ion-button size="small" [href]="l" data-test="app-pay-upi">
                  <ion-icon slot="start" name="phone-portrait-outline" aria-hidden="true"></ion-icon>
                  {{ 'pay.openUpi' | t: { amount: (amount() ?? 0 | rupees) } }}
                </ion-button>
              }
              <ion-button fill="clear" size="small" (click)="copyUpi(u.id)">
                <ion-icon slot="start" [name]="copied() ? 'checkmark-outline' : 'copy-outline'" aria-hidden="true"></ion-icon>
                {{ (copied() ? 'pay.copied' : 'pay.copyUpi') | t }}
              </ion-button>
            </div>
          </div>
          <ion-note class="hint">{{ 'appPay.payFirst' | t }}</ion-note>
        } @else {
          <p class="muted">{{ 'appPay.office' | t }}</p>
        }

        <p class="lbl">{{ 'appPay.howPaid' | t }}</p>
        <div class="chips" role="radiogroup" [attr.aria-label]="'receipt.mode' | t" data-field="app-pay-mode">
          @for (m of modes; track m) {
            <button type="button" class="chip" role="radio" [class.on]="mode() === m" [attr.aria-checked]="mode() === m" [attr.data-mode]="m" (click)="setMode(m)">
              {{ 'pay.mode.' + m | t }}
            </button>
          }
        </div>
        <ion-input
          [ngModel]="reference()"
          (ngModelChange)="reference.set($event ?? '')"
          data-field="app-pay-reference"
          [label]="refKey('label') | t"
          labelPlacement="stacked"
          fill="outline"
          [maxlength]="mode() === 'Cheque' ? 6 : 40"
          [abMask]="mode() === 'Cheque' ? 'digits' : 'upper'"
          [helperText]="refKey('help') | t"
        ></ion-input>
        <ion-input
          type="date"
          [ngModel]="paidOn()"
          (ngModelChange)="paidOn.set($event ?? '')"
          data-field="app-pay-date"
          [label]="'pay.paidOn' | t"
          labelPlacement="stacked"
          fill="outline"
          [max]="today"
        ></ion-input>
        <div class="proof">
          @if (proof(); as p) {
            <div class="proof-item">
              @if (p.previewUrl) {
                <img [src]="p.previewUrl" alt="" />
              } @else {
                <ion-icon name="document-outline" aria-hidden="true"></ion-icon>
              }
              <span>{{ p.name }}</span>
              <ion-button fill="clear" color="danger" size="small" (click)="removeProof()" [attr.aria-label]="'pay.removeProof' | t">
                <ion-icon slot="icon-only" name="close-outline" aria-hidden="true"></ion-icon>
              </ion-button>
            </div>
          } @else {
            <label class="add-proof">
              <input type="file" accept="image/*,application/pdf" (change)="chooseProof($event)" data-field="app-pay-proof" />
              @if (preparing()) {
                <ion-spinner name="crescent"></ion-spinner>
              } @else {
                <ion-icon name="camera-outline" aria-hidden="true"></ion-icon>
              }
              {{ 'appPay.addScreenshot' | t }}
            </label>
          }
        </div>
        @if (problem(); as p) {
          <p class="bad" role="alert" data-test="app-pay-error">{{ p | t }}</p>
        }
        @if (optional()) {
          <ion-button fill="clear" size="small" color="medium" (click)="close()">{{ 'appPay.notPaid' | t }}</ion-button>
        }
      }
    </section>
  `,
  styles: `
    .pay { display: flex; flex-direction: column; gap: 10px; padding: 14px 16px; margin: 12px 0; border-left: 5px solid var(--ion-color-warning); border-radius: 16px; }
    h2 { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 0; font-size: 1.05rem; }
    .amt { margin-left: auto; font-size: 1.35rem; color: var(--ion-color-primary-shade); }
    .upi { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
    .qr { border-radius: 12px; background: #fff; }
    .upi-side { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
    .payee { margin: 0; }
    .hint, .muted { font-size: 0.85rem; color: var(--ion-color-medium-shade); margin: 0; }
    .lbl { margin: 4px 0 0; font-weight: 700; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip { padding: 7px 14px; border-radius: 999px; border: 1.5px solid #d0d5dd; background: transparent; font: inherit; cursor: pointer; }
    .chip.on { border-color: var(--ion-color-primary); background: rgba(var(--ion-color-primary-rgb), 0.12); color: var(--ion-color-primary-shade); font-weight: 700; }
    .add-proof { display: inline-flex; align-items: center; gap: 8px; padding: 10px 14px; border: 1.5px dashed #b8c2cf; border-radius: 12px; cursor: pointer; font-weight: 600; }
    .add-proof input { position: absolute; opacity: 0; width: 1px; height: 1px; }
    .proof-item { display: flex; align-items: center; gap: 8px; img { width: 48px; height: 48px; object-fit: cover; border-radius: 8px; } }
    .bad { margin: 0; color: var(--ion-color-danger); font-weight: 600; }
  `,
})
export class AppPaymentComponent {
  private readonly i18n = inject(I18nService);

  /** "Lift deposit", "Sticker fee". */
  readonly label = input('');
  /** Amount to pay, when the society fixes it (null: the committee tells it). */
  readonly amount = input<number | null>(null);
  readonly upi = input<UpiPayee | null>(null);
  /** Note for the UPI app ("Lift deposit C-1102"). */
  readonly note = input('');
  readonly optional = input(false);

  readonly modes = RESIDENT_PAY_MODES;
  readonly today = todayIso();
  readonly open = signal(false);
  readonly mode = signal<ResidentPayMode>('UPI');
  readonly reference = signal('');
  readonly paidOn = signal(todayIso());
  readonly proof = signal<PreparedFile | null>(null);
  readonly preparing = signal(false);
  readonly copied = signal(false);
  readonly problem = signal<string | null>(null);
  readonly qr = signal<string | null>(null);

  readonly link = computed(() => {
    const u = this.upi();
    const a = this.amount();
    return u && a ? upiLink(u, a, this.note()) : null;
  });

  constructor() {
    effect(() => {
      const l = this.link();
      this.qr.set(null);
      if (l) void QRCode.toDataURL(l, { margin: 1, width: 240, errorCorrectionLevel: 'M' }).then((q) => this.qr.set(q)).catch(() => undefined);
    });
  }

  /** Whether the details are to be sent (always for a required fee). */
  readonly active = computed(() => !this.optional() || this.open());

  setMode(m: ResidentPayMode): void {
    this.mode.set(m);
    this.problem.set(null);
  }

  refKey(part: 'label' | 'help'): string {
    const key = { UPI: 'utr', 'Bank transfer': 'bank', Cash: 'cash', Cheque: 'cheque' }[this.mode()];
    return `pay.ref.${key}.${part}`;
  }

  async copyUpi(id: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(id);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      // Copy not allowed here; the id is shown on screen.
    }
  }

  async chooseProof(event: Event): Promise<void> {
    const el = event.target as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    this.preparing.set(true);
    this.problem.set(null);
    try {
      this.proof.set(await prepareFile(file, ['image', 'pdf']));
    } catch (err) {
      this.problem.set(err instanceof FilePrepError ? err.key : 'apply.file.unreadable');
    } finally {
      this.preparing.set(false);
    }
  }

  removeProof(): void {
    const p = this.proof();
    if (p?.previewUrl) URL.revokeObjectURL(p.previewUrl);
    this.proof.set(null);
  }

  close(): void {
    this.open.set(false);
    this.problem.set(null);
  }

  /** Checks what was entered; shows the problem and returns false when something is missing. */
  check(): boolean {
    if (!this.active()) return true;
    const ref = this.reference().trim();
    let key: string | null = null;
    if (!ref && !this.proof()) key = 'appPay.needRef';
    else if (this.mode() === 'Cheque' && ref && !/^\d{6}$/.test(ref)) key = 'appPay.badCheque';
    else if (this.mode() === 'Bank transfer' && ref && ref.replace(/\s/g, '').length < 6) key = 'appPay.badBank';
    else if (ref && !/^[A-Za-z0-9\-/ ]+$/.test(ref)) key = 'appPay.badRef';
    else if (!this.paidOn() || this.paidOn() > this.today) key = 'appPay.badDate';
    this.problem.set(key);
    return key === null;
  }

  /** null when nothing is to be sent (an optional fee not paid). */
  value(): AppPaymentValue | null {
    if (!this.active()) return null;
    return { mode: this.mode(), reference: this.reference().trim().toUpperCase(), paidOn: this.paidOn(), proof: this.proof() };
  }
}
