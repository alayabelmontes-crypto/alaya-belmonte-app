import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  AlertController,
  IonBackButton,
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonLabel,
  IonList,
  IonModal,
  IonRefresher,
  IonRefresherContent,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTextarea,
  IonTitle,
  IonToolbar,
  ModalController,
  RefresherCustomEvent,
  ToastController,
  ViewWillEnter,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../../core/api/api.service';
import { I18nService } from '../../../core/i18n/i18n.service';
import { TranslatePipe } from '../../../core/i18n/translate.pipe';
import { COMMITTEE_ROLES } from '../../../core/models/role';
import { SessionStore } from '../../../core/session/session.store';
import { RupeesPipe } from '../../../shared/rupees.pipe';
import {
  ApplicationDetail,
  ApplicationFile,
  DecideRequest,
  PAYMENT_MODES,
  PaymentMode,
  mainStatus,
} from '../application.model';
import { ApplicationsService } from '../applications.service';
import { FileViewerComponent } from '../components/file-viewer.component';
import { AppReceiptDownloadService } from '../../receipt/app-receipt-download.service';
import { IssuePanelComponent } from '../components/issue-panel.component';
import { StatusChipComponent } from '../components/status-chip.component';
import { fieldLabel, formType } from '../form-config';
import { chequeNumberValidator } from '../../dues/cheque.validator';

@Component({
  selector: 'app-application-detail',
  imports: [
    DatePipe,
    ReactiveFormsModule,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonBackButton,
    IonTitle,
    IonContent,
    IonRefresher,
    IonRefresherContent,
    IonCard,
    IonCardHeader,
    IonCardTitle,
    IonCardContent,
    IonList,
    IonItem,
    IonLabel,
    IonIcon,
    IonButton,
    IonSpinner,
    IonSelect,
    IonSelectOption,
    IonTextarea,
    IonInput,
    IonModal,
    StatusChipComponent,
    IssuePanelComponent,
    TranslatePipe,
    RupeesPipe,
  ],
  templateUrl: './application-detail.page.html',
  styleUrl: './application-detail.page.scss',
})
export class ApplicationDetailPage implements ViewWillEnter {
  private readonly apps = inject(ApplicationsService);
  private readonly session = inject(SessionStore);
  private readonly modals = inject(ModalController);
  private readonly toasts = inject(ToastController);
  private readonly i18n = inject(I18nService);
  private readonly fb = inject(FormBuilder);
  private readonly alerts = inject(AlertController);
  readonly letters = inject(AppReceiptDownloadService);

  /** Route parameter :appNo. */
  readonly appNo = input.required<string>();
  /** ?act=approve (from the "To act on" list): opens the approve step once loaded. */
  readonly act = input<string>('');
  private actDone = false;
  readonly app = signal<ApplicationDetail | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly saving = signal(false);
  readonly paymentModes = PAYMENT_MODES;
  /** Open decision dialog. */
  readonly dialog = signal<'approve' | 'reject' | null>(null);

  readonly isCommittee = computed(() => COMMITTEE_ROLES.includes(this.session.role() ?? 'resident'));
  readonly backHref = computed(() => (this.isCommittee() ? '/applications' : '/my-applications'));
  readonly typeLabel = computed(() => formType(this.app()?.type ?? '')?.label ?? '');
  readonly status = computed(() => (this.app() ? mainStatus(this.app()!) : ''));
  readonly fieldRows = computed(() => {
    const a = this.app();
    if (!a) return [];
    const order = formType(a.type)?.fields.map((f) => f.key) ?? Object.keys(a.fields);
    return order.filter((k) => a.fields[k]).map((k) => ({ label: fieldLabel(a.type, k), value: a.fields[k] }));
  });
  /** The chairman, secretary or admin can approve or reject (one approval is final). */
  readonly canDecide = computed(() => {
    const c = this.app()?.can;
    return !!c && (c.chairman || c.secretary);
  });
  /** BOTH rule: this chairman / secretary already approved; the other one still has to. */
  readonly waitingForOther = computed(() => {
    const a = this.app();
    return !!a && a.approvalRule === 'BOTH' && a.myDecision === 'Approved' && a.finalStatus === 'Pending';
  });
  readonly otherRole = computed(() => (this.session.role() === 'chairman' ? 'secretary' : 'chairman'));
  readonly needsPayment = computed(() => {
    const a = this.app();
    return !!a && a.paymentApplicable && (a.paymentStatus === 'Pending' || a.paymentStatus === 'Rejected');
  });
  /** The fee may be skipped when approving (e.g. vehicle sticker). */
  /** The screenshot the resident added to the payment. */
  readonly proofFile = computed(() => {
    const a = this.app();
    const id = a?.paymentReport?.proofFileId;
    return id ? (a!.files.find((f) => f.id === id && !f.deleted) ?? null) : null;
  });
  readonly paymentOptional = computed(() => !!this.app()?.paymentOptional);
  readonly paymentLabel = computed(() => formType(this.app()?.type ?? '')?.paymentLabel || this.i18n.t('detail.payment'));
  readonly isIssue = computed(() => formType(this.app()?.type ?? '')?.workflow === 'issue');
  readonly hasReceipt = computed(() => {
    const a = this.app();
    return !!a && a.finalStatus === 'Approved' && !!formType(a.type)?.receipt;
  });

  readonly decisionForm = this.fb.group({
    amount: this.fb.control<number | null>(null),
    mode: this.fb.nonNullable.control<PaymentMode>('Cash'),
    reference: this.fb.nonNullable.control('', [Validators.maxLength(60)]),
    remarks: this.fb.nonNullable.control('', [Validators.maxLength(1000)]),
  }, { validators: chequeNumberValidator('mode', 'reference', 'amount') });

  ionViewWillEnter(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    // Opened before in this sign-in: show it at once; the fresh copy replaces it.
    const last = this.apps.peekGet(this.appNo());
    if (last && this.app()?.appNo !== last.appNo) this.setApp(last);
    try {
      this.setApp(await this.apps.get(this.appNo()));
      if (!this.actDone && this.act() === 'approve' && this.canDecide() && this.app()?.finalStatus === 'Pending') {
        this.actDone = true;
        this.openDecision('approve');
      }
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    } finally {
      this.loading.set(false);
    }
  }

  async refresh(event: RefresherCustomEvent): Promise<void> {
    await this.load();
    await event.target.complete();
  }

  setApp(app: ApplicationDetail): void {
    this.app.set(app);
  }

  fileLabel(file: ApplicationFile): string {
    const a = this.app();
    if (file.fieldKey === 'migrated') return this.i18n.t('detail.migratedFile');
    if (file.fieldKey === 'proof') return this.i18n.t('detail.paymentProof');
    return formType(a?.type ?? '')?.files.find((f) => f.key === file.fieldKey)?.label ?? file.fieldKey;
  }

  /** Old Google Form answers with no field in the app. */
  readonly legacyRows = computed(() =>
    Object.entries(this.app()?.legacy ?? {}).map(([label, value]) => ({ label, value: String(value) })),
  );

  async openFile(file: ApplicationFile): Promise<void> {
    const modal = await this.modals.create({
      component: FileViewerComponent,
      componentProps: { fileId: file.id },
    });
    await modal.present();
  }

  /** Opens the approve or reject dialog. Approving asks for the payment received when it is still due. */
  openDecision(kind: 'approve' | 'reject'): void {
    const a = this.app();
    if (!a) return;
    const f = this.decisionForm.controls;
    // A rejection always needs a fresh reason; an approval starts from the current remarks.
    // What the resident said they paid is filled in; the committee checks it against the bank / UPI app.
    const pr = a.paymentReport;
    const mode = pr && (PAYMENT_MODES as readonly string[]).includes(pr.mode) ? (pr.mode as PaymentMode) : 'Cash';
    this.decisionForm.reset({ amount: a.paymentDue ?? null, mode, reference: pr?.reference ?? '', remarks: kind === 'reject' ? '' : a.remarks || '' });
    f.amount.setValidators(
      kind === 'approve' && this.needsPayment()
        ? [...(this.paymentOptional() ? [] : [Validators.required]), Validators.min(1), Validators.max(1000000), Validators.pattern(/^\d+$/)]
        : [],
    );
    f.remarks.setValidators(kind === 'reject' ? [Validators.required, Validators.maxLength(1000)] : [Validators.maxLength(1000)]);
    f.amount.updateValueAndValidity();
    f.remarks.updateValueAndValidity();
    this.dialog.set(kind);
  }

  async submitDecision(): Promise<void> {
    const a = this.app();
    const kind = this.dialog();
    if (!a || !kind || this.saving()) return;
    // A rejection only needs its reason (payment fields are for approving).
    if (kind === 'approve' ? this.decisionForm.invalid : this.decisionForm.controls.remarks.invalid) {
      this.decisionForm.markAllAsTouched();
      return;
    }
    const v = this.decisionForm.getRawValue();
    const req: DecideRequest = { appNo: a.appNo, decision: kind === 'approve' ? 'Approved' : 'Rejected' };
    const amountGiven = v.amount !== null && String(v.amount).trim() !== '';
    if (kind === 'approve' && this.needsPayment() && (!this.paymentOptional() || amountGiven)) {
      req.payment = { amount: Number(v.amount), mode: v.mode, reference: v.reference.trim() };
    }
    if (v.remarks.trim() !== (a.remarks || '')) req.remarks = v.remarks.trim();
    if (await this.send(req)) this.dialog.set(null);
  }

  /** Re-opens a decided application (back to Pending). A lift permit is cancelled until it is approved again. */
  async reopen(): Promise<void> {
    const a = this.app();
    if (!a) return;
    const alert = await this.alerts.create({
      header: this.i18n.t('detail.reopenTitle'),
      message: this.i18n.t(a.permit ? 'detail.reopenPermit' : 'detail.reopenMessage'),
      buttons: [
        { text: this.i18n.t('common.cancel'), role: 'cancel' },
        { text: this.i18n.t('detail.reopen'), role: 'confirm' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role === 'confirm') await this.send({ appNo: a.appNo, decision: 'Pending' });
  }

  private async send(req: DecideRequest): Promise<boolean> {
    const before = this.app()?.finalStatus;
    this.saving.set(true);
    try {
      const updated = await this.apps.decide(req);
      this.setApp(updated);
      const changed = before !== updated.finalStatus;
      const waiting = req.decision === 'Approved' && updated.finalStatus === 'Pending';
      await this.toast(
        changed
          ? this.i18n.t('detail.savedStatus', { status: this.i18n.t('status.' + updated.finalStatus) })
          : waiting
            ? this.i18n.t('detail.savedWaiting', { role: this.i18n.t('role.' + this.otherRole()) })
            : this.i18n.t('common.saved'),
        'success',
      );
      return true;
    } catch (err) {
      await this.toast(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'), 'danger');
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  private async toast(message: string, color: string): Promise<void> {
    // A problem stays until it is read (with a close button); good news goes away by itself.
    const problem = color === 'danger';
    const t = await this.toasts.create({
      message,
      color,
      duration: problem ? 8000 : 3000,
      position: 'top',
      buttons: problem ? [{ text: 'OK', role: 'cancel' }] : [],
    });
    await t.present();
  }
}
