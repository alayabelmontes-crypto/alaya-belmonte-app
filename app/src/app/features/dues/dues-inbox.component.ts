import { Component, ElementRef, OnInit, effect, inject, input, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonButton, IonIcon, ModalController, ToastController } from '@ionic/angular/standalone';

import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { IntegrityNoticeComponent } from '../../shared/integrity-notice.component';
import { RupeesPipe } from '../../shared/rupees.pipe';
import { FileViewerComponent } from '../applications/components/file-viewer.component';
import { formatDate } from '../receipt/receipt';
import { DuesInbox, DuesPayment, monthsSummary } from './dues.model';
import { DuesService } from './dues.service';
import { DuesReviewActionsComponent } from './dues-review-actions.component';

/**
 * "To confirm" on the maintenance screen: payments residents reported (check
 * the bank / UPI app or the cash book, then approve or reject with a
 * reason). The chairman, secretary or admin approves, optionally adding a
 * file (bank statement, cash book page). Nobody confirms their own.
 */
@Component({
  selector: 'app-dues-inbox',
  imports: [DuesReviewActionsComponent, IntegrityNoticeComponent, IonButton, IonIcon, RupeesPipe, TranslatePipe],
  template: `
    @if (inbox(); as box) {
      @if (box.payments.length) {
        <section class="inbox" data-test="dues-inbox">
          <h2>
            <ion-icon name="notifications-outline" aria-hidden="true"></ion-icon>
            {{ 'inbox.title' | t: { n: box.payments.length } }}
          </h2>
          <app-integrity-notice [count]="box.tampered" />
          @for (p of box.payments; track p.paymentId) {
            <div
              class="card surface"
              [class.focus]="focus() === p.paymentId"
              [attr.data-inbox-payment]="p.paymentId"
              role="link"
              tabindex="0"
              [attr.aria-label]="'inbox.openAria' | t: { flat: p.flatNo, months: summary(p), amount: (p.amount | rupees) }"
              (click)="open(p, $event)"
              (keydown.enter)="open(p, $event)"
            >
              @if (focus() === p.paymentId) {
                <div class="focus-tag">{{ 'inbox.fromEmail' | t }}</div>
              }
              <div class="head">
                <span class="flat-badge" data-test="inbox-flat">
                  <ion-icon name="business-outline" aria-hidden="true"></ion-icon>{{ p.flatNo }}
                </span>
                <strong class="amount" data-test="inbox-amount">{{ p.amount | rupees }}</strong>
              </div>
              <div class="months" data-test="inbox-months">{{ summary(p) }}</div>
              <div class="tags">
                <span class="tag">{{ 'dues.planName.' + p.plan | t }}</span>
                @if (p.occupancy) {
                  <span class="tag">{{ 'dues.occ.' + p.occupancy | t }}</span>
                }
                @if (p.lateFee) {
                  <span class="tag late" data-test="inbox-late">{{ 'inbox.lateFee' | t: { amount: (p.lateFee | rupees) } }}</span>
                }
              </div>
              <div class="meta">
                <ion-icon [name]="p.mode === 'Cash' ? 'cash-outline' : p.mode === 'Cheque' ? 'document-outline' : p.mode === 'UPI' ? 'phone-portrait-outline' : 'business-outline'" aria-hidden="true"></ion-icon>
                {{ 'inbox.paidOn' | t: { date: date(p.receivedOn), mode: p.mode } }}
                @if (p.reference) {
                  · {{ 'inbox.ref' | t }} <span class="ref">{{ p.reference }}</span>
                }
              </div>
              <div class="actions">
                @if (p.proofFileId) {
                  <ion-button fill="outline" size="small" (click)="viewProof(p)" data-test="inbox-proof">
                    <ion-icon slot="start" name="image-outline" aria-hidden="true"></ion-icon>{{ 'inbox.screenshot' | t }}
                  </ion-button>
                }
                <app-dues-review-actions [payment]="p" [canReview]="box.canReview" prefix="inbox" (done)="reviewed()" />
                <span class="open-hint" aria-hidden="true">{{ 'inbox.openDetails' | t }} <ion-icon name="chevron-forward-outline"></ion-icon></span>
              </div>
            </div>
          }
        </section>
      }
    }
  `,
  styles: `
    .inbox { margin-bottom: 16px; }
    h2 { display: flex; align-items: center; gap: 8px; font-size: 1.05rem; margin: 4px 0 10px; }
    .card { position: relative; padding: 14px 16px; margin-bottom: 12px; border-left: 5px solid var(--ion-color-warning); border-radius: 16px; cursor: pointer; transition: box-shadow 0.2s ease, transform 0.15s ease; }
    .card:focus-visible { outline: 3px solid var(--ion-color-secondary); outline-offset: 2px; }
    @media (hover: hover) { .card:hover { transform: translateY(-1px); box-shadow: 0 8px 22px rgba(20, 40, 80, 0.12); } }
    .card.focus { box-shadow: 0 0 0 3px var(--ion-color-secondary), var(--ab-shadow-strong); }
    .focus-tag { display: inline-block; margin-bottom: 6px; padding: 2px 10px; border-radius: 999px; background: var(--ion-color-secondary); color: #fff; font-size: 0.75rem; font-weight: 700; }
    .head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .flat-badge { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 10px; background: var(--ion-color-primary); color: #fff; font-weight: 800; font-size: 1.05rem; letter-spacing: 0.02em; ion-icon { font-size: 1rem; } }
    .amount { font-size: 1.45rem; font-weight: 800; color: var(--ion-color-primary-shade); white-space: nowrap; }
    .months { margin-top: 10px; font-size: 1.2rem; font-weight: 700; color: var(--ion-text-color); }
    .tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
    .tag { padding: 2px 10px; border-radius: 999px; background: #eef2f7; color: #45566b; font-size: 0.78rem; font-weight: 600; }
    .tag.late { background: #fdecec; color: var(--ion-color-danger-shade); }
    .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 8px; font-size: 0.86rem; color: var(--ion-color-medium-shade); ion-icon { font-size: 1rem; } }
    .ref { font-family: monospace; color: var(--ion-text-color); }
    .open-hint { margin-left: auto; display: inline-flex; align-items: center; gap: 2px; font-size: 0.85rem; font-weight: 600; color: var(--ion-color-primary); }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 10px; padding-top: 10px; border-top: 1px solid #eef1f5; }
    .muted { font-size: 0.85rem; color: var(--ion-color-medium-shade); }
    .error { color: var(--ion-color-danger); }
  `,
})
export class DuesInboxComponent implements OnInit {
  private readonly dues = inject(DuesService);
  private readonly i18n = inject(I18nService);
  private readonly toasts = inject(ToastController);
  private readonly modals = inject(ModalController);
  private readonly router = inject(Router);

  private readonly host = inject(ElementRef<HTMLElement>);
  /** Fired after a payment is approved or rejected, so the page reloads its figures. */
  readonly changed = output<void>();
  /** From an email link (?review=MD-00012): that card is highlighted and scrolled to. */
  readonly focus = input<string>('');
  private shownFocus = '';
  readonly inbox = signal<DuesInbox | null>(null);
  private loadedAt = 0;

  constructor() {
    effect(() => {
      const f = this.focus();
      const box = this.inbox();
      if (!f || !box || f === this.shownFocus) return;
      this.shownFocus = f;
      if (!box.payments.some((p) => p.paymentId === f)) {
        void this.toast(this.i18n.t('inbox.alreadyReviewed', { id: f }), 'medium');
        return;
      }
      const selector = `[data-inbox-payment="${f}"]`;
      setTimeout(() => (this.host.nativeElement as HTMLElement).querySelector(selector)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 350);
    });
  }

  ngOnInit(): void {
    void this.load();
  }

  /** Reloads the list (calls within a second of the last one are skipped: page enter and init can both ask). */
  async load(force = false): Promise<void> {
    if (!force && Date.now() - this.loadedAt < 1000) return;
    this.loadedAt = Date.now();
    const last = this.dues.peekInbox();
    if (last && !this.inbox()) this.inbox.set(last);
    try {
      this.inbox.set(await this.dues.inbox());
    } catch {
      // The rest of the screen still works; the list shows again on the next refresh.
      this.inbox.set(null);
    }
  }

  /** Opens the flat's page at this payment (buttons on the card keep their own action). */
  open(p: DuesPayment, event: Event): void {
    if ((event.target as HTMLElement | null)?.closest('ion-button, button, a, label, input, app-dues-review-actions')) return;
    void this.router.navigate(['/dues/flat', p.flatNo], { queryParams: { fy: p.fy, payment: p.paymentId } });
  }

  summary(p: DuesPayment): string {
    return monthsSummary(p.months, p.fy, (k, params) => this.i18n.t(k, params));
  }

  date(iso: string): string {
    return formatDate(iso);
  }

  async viewProof(p: DuesPayment): Promise<void> {
    const modal = await this.modals.create({ component: FileViewerComponent, componentProps: { fileId: p.proofFileId } });
    await modal.present();
  }

  /** After an approve / reject: the list and the page figures are reloaded. */
  async reviewed(): Promise<void> {
    await this.load(true);
    this.changed.emit();
  }

  private async toast(message: string, color: string): Promise<void> {
    const t = await this.toasts.create({ message, color, duration: 3000, position: 'top' });
    await t.present();
  }
}
