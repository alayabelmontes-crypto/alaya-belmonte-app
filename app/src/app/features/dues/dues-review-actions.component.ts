import { Component, inject, input, output, signal } from '@angular/core';
import { AlertController, IonButton, IonIcon, IonSpinner, ToastController } from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { RupeesPipe } from '../../shared/rupees.pipe';
import { PreparedFile } from '../applications/application.model';
import { DuesPayment } from './dues.model';
import { DuesService } from './dues.service';
import { OfficeFilePickerComponent } from './office-file-picker.component';

/**
 * Approve / reject buttons for a payment a resident reported (status
 * Pending). Used on the "To confirm" list and on a flat's page, so the
 * chairman, secretary or admin can check it wherever they see it.
 * Approving opens a small step where an office file (bank statement, cash
 * book page) can be added; it is optional. Rejecting asks for a reason.
 * A payment the user reported themselves (`p.mine`) can still be approved;
 * the server marks it as reviewed by the same person.
 */
@Component({
  selector: 'app-dues-review-actions',
  standalone: true,
  imports: [OfficeFilePickerComponent, IonButton, IonIcon, IonSpinner, RupeesPipe, TranslatePipe],
  template: `
    @let p = payment();
    @if (p.mine && canReview()) {
      <span class="own" data-test="review-mine">{{ 'inbox.yours' | t }}</span>
    }
    @if (!canReview()) {
      <span class="muted">{{ 'inbox.committeeOnly' | t }}</span>
    } @else if (!approving()) {
      <ion-button size="small" color="success" (click)="approve()" [disabled]="busy()" [attr.data-test]="prefix() + '-approve'">
        <ion-icon slot="start" name="checkmark-outline" aria-hidden="true"></ion-icon>{{ 'inbox.approve' | t }}
      </ion-button>
      <ion-button size="small" fill="outline" color="danger" (click)="reject()" [disabled]="busy()" [attr.data-test]="prefix() + '-reject'">
        <ion-icon slot="start" name="close-outline" aria-hidden="true"></ion-icon>{{ 'inbox.reject' | t }}
      </ion-button>
      @if (busy()) {
        <ion-spinner name="crescent"></ion-spinner>
      }
    } @else {
      <div class="approve-panel" [attr.data-test]="prefix() + '-approve-panel'">
        <strong>{{ 'inbox.approveTitle' | t: { flat: p.flatNo, amount: (p.amount | rupees) } }}</strong>
        <p>{{ 'inbox.approveHelp' | t }}</p>
        <app-office-file-picker [(file)]="officeFile" [disabled]="busy()" [field]="prefix() + '-office-file'" />
        <div class="panel-actions">
          <ion-button color="success" (click)="confirmApprove()" [disabled]="busy()" [attr.data-test]="prefix() + '-approve-confirm'">
            @if (busy()) {
              <ion-spinner slot="start" name="crescent"></ion-spinner>
            } @else {
              <ion-icon slot="start" name="checkmark-outline" aria-hidden="true"></ion-icon>
            }
            {{ 'inbox.approveConfirm' | t }}
          </ion-button>
          <ion-button fill="clear" (click)="cancelApprove()" [disabled]="busy()">{{ 'common.cancel' | t }}</ion-button>
        </div>
      </div>
    }
  `,
  styles: `
    :host { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    :host(.open) { display: flex; flex-basis: 100%; }
    ion-button { margin: 0; --border-radius: 10px; }
    .muted { font-size: 0.85rem; color: var(--ion-color-medium-shade); }
    .own { flex-basis: 100%; font-size: 0.85rem; font-weight: 600; color: var(--ion-color-warning-shade); }
    .approve-panel { flex: 1 1 100%; display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 14px; background: #eef8f1; border: 1px solid #cde8d6; cursor: default; }
    .approve-panel p { margin: 0; font-size: 0.86rem; color: var(--ion-color-medium-shade); }
    .panel-actions { display: flex; flex-wrap: wrap; gap: 6px; }
  `,
  host: { '[class.open]': 'approving()', '(click)': '$event.stopPropagation()' },
})
export class DuesReviewActionsComponent {
  private readonly dues = inject(DuesService);
  private readonly i18n = inject(I18nService);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);

  readonly payment = input.required<DuesPayment>();
  readonly canReview = input(false);
  /** Start of the data-test names (inbox-approve, flat-approve, …). */
  readonly prefix = input('inbox');
  /** Fired after the payment was approved or rejected. */
  readonly done = output<'Approve' | 'Reject'>();

  readonly busy = signal(false);
  readonly approving = signal(false);
  readonly officeFile = signal<PreparedFile | null>(null);

  approve(): void {
    this.officeFile.set(null);
    this.approving.set(true);
  }

  cancelApprove(): void {
    this.approving.set(false);
    this.officeFile.set(null);
  }

  async confirmApprove(): Promise<void> {
    this.busy.set(true);
    let fileId: string | undefined;
    try {
      const f = this.officeFile();
      if (f) {
        fileId = (await this.dues.uploadOfficeFile({ mimeType: f.mimeType, fileName: f.name.slice(0, 120), dataBase64: f.dataBase64 })).fileId;
      }
    } catch (err) {
      this.busy.set(false);
      await this.toast(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'), 'danger');
      return;
    }
    if (await this.review('Approve', undefined, fileId)) this.cancelApprove();
  }

  async reject(): Promise<void> {
    const p = this.payment();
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
            void this.review('Reject', reason);
            return true;
          },
        },
      ],
    });
    await alert.present();
  }

  private async review(decision: 'Approve' | 'Reject', reason?: string, fileId?: string): Promise<boolean> {
    const p = this.payment();
    this.busy.set(true);
    try {
      await this.dues.review(p.paymentId, decision, reason, fileId);
      await this.toast(this.i18n.t(decision === 'Approve' ? 'inbox.approved' : 'inbox.rejected', { id: p.paymentId, flat: p.flatNo }), 'success');
      this.done.emit(decision);
      return true;
    } catch (err) {
      await this.toast(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'), 'danger');
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  private async toast(message: string, color: string): Promise<void> {
    const t = await this.toasts.create({ message, color, duration: 3000, position: 'top' });
    await t.present();
  }
}
