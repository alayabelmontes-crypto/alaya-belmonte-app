import { Component, ElementRef, OnInit, effect, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertController, IonButton, IonIcon, IonSpinner, ModalController, ToastController } from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { RupeesPipe } from '../../shared/rupees.pipe';
import { FileViewerComponent } from '../applications/components/file-viewer.component';
import { formatDate } from '../receipt/receipt';
import { DuesInbox, DuesPayment, Occupancy, OccupancyRequest, monthsSummary } from './dues.model';
import { DuesService } from './dues.service';

/**
 * "To confirm" on the maintenance screen: payments residents reported (check
 * the UPI / bank app, then approve or reject with a reason) and owner/tenant
 * choices. Only the chairman and secretary approve payments; the admin sees
 * the list. Nobody confirms their own.
 */
@Component({
  selector: 'app-dues-inbox',
  imports: [RouterLink, IonButton, IonIcon, IonSpinner, RupeesPipe, TranslatePipe],
  template: `
    @if (inbox(); as box) {
      @if (box.payments.length || box.occupancy.length) {
        <section class="inbox" data-test="dues-inbox">
          <h2>
            <ion-icon name="notifications-outline" aria-hidden="true"></ion-icon>
            {{ 'inbox.title' | t: { n: box.payments.length + box.occupancy.length } }}
          </h2>
          @if (box.tampered) {
            <p class="error" role="alert">{{ 'dues.tampered' | t: { n: box.tampered } }}</p>
          }
          @for (p of box.payments; track p.paymentId) {
            <div class="card surface" [class.focus]="focus() === p.paymentId" [attr.data-inbox-payment]="p.paymentId">
              @if (focus() === p.paymentId) {
                <div class="focus-tag">{{ 'inbox.fromEmail' | t }}</div>
              }
              <div class="line1">
                <strong>{{ p.amount | rupees }}</strong>
                <a class="flat" [routerLink]="['/dues/flat', p.flatNo]" [queryParams]="{ fy: p.fy }">{{ p.flatNo }}</a>
              </div>
              <div class="line2">{{ summary(p) }} · {{ 'dues.planName.' + p.plan | t }}{{ p.occupancy ? ' · ' + ('dues.occ.' + p.occupancy | t) : '' }}</div>
              <div class="line3">
                {{ 'inbox.paidOn' | t: { date: date(p.receivedOn), mode: p.mode } }}
                @if (p.reference) {
                  · {{ 'inbox.ref' | t }} <span class="ref">{{ p.reference }}</span>
                }
              </div>
              @if (p.occupancyUnconfirmed) {
                <div class="line3 occ-note">{{ 'inbox.alsoConfirms' | t: { choice: ('dues.occ.' + p.occupancy | t) } }}</div>
              }
              <div class="actions">
                @if (p.proofFileId) {
                  <ion-button fill="outline" size="small" (click)="viewProof(p)" data-test="inbox-proof">
                    <ion-icon slot="start" name="image-outline" aria-hidden="true"></ion-icon>{{ 'inbox.screenshot' | t }}
                  </ion-button>
                }
                @if (box.canReview && !p.mine) {
                  <ion-button size="small" color="success" (click)="approve(p)" [disabled]="busy() === p.paymentId" data-test="inbox-approve">
                    <ion-icon slot="start" name="checkmark-outline" aria-hidden="true"></ion-icon>{{ 'inbox.approve' | t }}
                  </ion-button>
                  <ion-button size="small" fill="outline" color="danger" (click)="reject(p)" [disabled]="busy() === p.paymentId" data-test="inbox-reject">
                    {{ 'inbox.reject' | t }}
                  </ion-button>
                } @else if (p.mine) {
                  <span class="muted">{{ 'inbox.yours' | t }}</span>
                } @else {
                  <span class="muted">{{ 'inbox.committeeOnly' | t }}</span>
                }
                @if (busy() === p.paymentId) {
                  <ion-spinner name="crescent"></ion-spinner>
                }
              </div>
            </div>
          }
          @for (o of box.occupancy; track o.userId) {
            <div class="card surface occ" [class.focus]="focus() === 'occupancy'" [attr.data-inbox-occupancy]="o.flatNo">
              <div class="line1">
                <strong>{{ 'inbox.occTitle' | t: { name: o.name || o.flatNo, choice: ('dues.occ.' + o.occupancy | t) } }}</strong>
                <span class="flat">{{ o.flatNo }}</span>
              </div>
              <div class="line3">{{ 'inbox.occHelp' | t }}</div>
              <div class="actions">
                @if (o.mine) {
                  <span class="muted">{{ 'inbox.yoursOcc' | t }}</span>
                } @else {
                  <ion-button size="small" [fill]="o.occupancy === 'Owner' ? 'solid' : 'outline'" (click)="confirm(o, 'Owner')" data-test="inbox-owner">
                    {{ 'inbox.confirmAs' | t: { choice: ('dues.occ.Owner' | t) } }}
                  </ion-button>
                  <ion-button size="small" [fill]="o.occupancy === 'Tenant' ? 'solid' : 'outline'" (click)="confirm(o, 'Tenant')" data-test="inbox-tenant">
                    {{ 'inbox.confirmAs' | t: { choice: ('dues.occ.Tenant' | t) } }}
                  </ion-button>
                  <ion-button size="small" fill="clear" color="danger" (click)="confirm(o, null)">{{ 'inbox.reject' | t }}</ion-button>
                }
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
    .card { padding: 14px 16px; margin-bottom: 10px; border-left: 4px solid var(--ion-color-warning); transition: box-shadow 0.3s ease; }
    .card.focus { box-shadow: 0 0 0 3px var(--ion-color-secondary), var(--ab-shadow-strong); }
    .focus-tag { display: inline-block; margin-bottom: 6px; padding: 2px 10px; border-radius: 999px; background: var(--ion-color-secondary); color: #fff; font-size: 0.75rem; font-weight: 700; }
    .occ-note { color: var(--ion-color-primary); font-weight: 600; }
    .card.occ { border-left-color: var(--ion-color-primary); }
    .line1 { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
    .line1 strong { font-size: 1.1rem; }
    .flat { font-weight: 700; color: var(--ion-color-primary-shade); }
    .line2, .line3 { font-size: 0.88rem; color: var(--ion-color-medium-shade); margin-top: 2px; }
    .ref { font-family: monospace; color: var(--ion-text-color); }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; }
    .muted { font-size: 0.85rem; color: var(--ion-color-medium-shade); }
    .error { color: var(--ion-color-danger); }
  `,
})
export class DuesInboxComponent implements OnInit {
  private readonly dues = inject(DuesService);
  private readonly i18n = inject(I18nService);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  private readonly modals = inject(ModalController);

  private readonly host = inject(ElementRef<HTMLElement>);
  /** Fired after a payment is approved or rejected, so the page reloads its figures. */
  readonly changed = output<void>();
  /** From an email link (?review=MD-00012 or ?review=occupancy): that card is highlighted and scrolled to. */
  readonly focus = input<string>('');
  private shownFocus = '';
  readonly inbox = signal<DuesInbox | null>(null);
  readonly busy = signal<string | null>(null);
  private loadedAt = 0;

  constructor() {
    effect(() => {
      const f = this.focus();
      const box = this.inbox();
      if (!f || !box || f === this.shownFocus) return;
      this.shownFocus = f;
      const found = f === 'occupancy' ? box.occupancy.length > 0 : box.payments.some((p) => p.paymentId === f);
      if (!found) {
        void this.toast(this.i18n.t(f === 'occupancy' ? 'inbox.occDone' : 'inbox.alreadyReviewed', { id: f }), 'medium');
        return;
      }
      const selector = f === 'occupancy' ? '[data-inbox-occupancy]' : `[data-inbox-payment="${f}"]`;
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
    try {
      this.inbox.set(await this.dues.inbox());
    } catch {
      // The rest of the screen still works; the list shows again on the next refresh.
      this.inbox.set(null);
    }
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

  async approve(p: DuesPayment): Promise<void> {
    const alert = await this.alerts.create({
      header: this.i18n.t('inbox.approveTitle', { flat: p.flatNo, amount: String(p.amount) }),
      message: this.i18n.t('inbox.approveHelp'),
      buttons: [
        { text: this.i18n.t('common.cancel'), role: 'cancel' },
        { text: this.i18n.t('inbox.approve'), handler: () => void this.review(p, 'Approve') },
      ],
    });
    await alert.present();
  }

  async reject(p: DuesPayment): Promise<void> {
    const alert = await this.alerts.create({
      header: this.i18n.t('inbox.rejectTitle', { flat: p.flatNo }),
      message: this.i18n.t('inbox.rejectHelp'),
      inputs: [{ name: 'reason', type: 'textarea', placeholder: this.i18n.t('dues.voidReason'), attributes: { maxlength: 300 } }],
      buttons: [
        { text: this.i18n.t('common.cancel'), role: 'cancel' },
        {
          text: this.i18n.t('inbox.reject'),
          role: 'destructive',
          handler: (v: { reason?: string }) => {
            const reason = (v.reason ?? '').trim();
            if (!reason) {
              void this.toast(this.i18n.t('dues.voidReasonRequired'), 'warning');
              return false;
            }
            void this.review(p, 'Reject', reason);
            return true;
          },
        },
      ],
    });
    await alert.present();
  }

  private async review(p: DuesPayment, decision: 'Approve' | 'Reject', reason?: string): Promise<void> {
    this.busy.set(p.paymentId);
    try {
      await this.dues.review(p.paymentId, decision, reason);
      await this.toast(this.i18n.t(decision === 'Approve' ? 'inbox.approved' : 'inbox.rejected', { id: p.paymentId, flat: p.flatNo }), 'success');
      await this.load(true);
      this.changed.emit();
    } catch (err) {
      await this.toast(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'), 'danger');
    } finally {
      this.busy.set(null);
    }
  }

  async confirm(o: OccupancyRequest, occupancy: Occupancy | null): Promise<void> {
    try {
      await this.dues.confirmOccupancy(o.userId, occupancy ? 'Approve' : 'Reject', occupancy ?? undefined);
      await this.toast(
        occupancy
          ? this.i18n.t('inbox.occConfirmed', { flat: o.flatNo, choice: this.i18n.t('dues.occ.' + occupancy) })
          : this.i18n.t('inbox.occRejected', { flat: o.flatNo }),
        'success',
      );
      await this.load(true);
    } catch (err) {
      await this.toast(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'), 'danger');
    }
  }

  private async toast(message: string, color: string): Promise<void> {
    const t = await this.toasts.create({ message, color, duration: 3000, position: 'top' });
    await t.present();
  }
}
