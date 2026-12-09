import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import {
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
  IonItem,
  IonLabel,
  IonList,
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
import {
  ApplicationDetail,
  ApplicationFile,
  DECISIONS,
  DecideRequest,
  Decision,
  PAYMENT_STATUSES,
  PaymentStatus,
  mainStatus,
} from '../application.model';
import { ApplicationsService } from '../applications.service';
import { FileViewerComponent } from '../components/file-viewer.component';
import { StatusChipComponent } from '../components/status-chip.component';
import { fieldLabel, formType } from '../form-config';

@Component({
  selector: 'app-application-detail',
  imports: [
    DatePipe,
    ReactiveFormsModule,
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
    StatusChipComponent,
    TranslatePipe,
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

  /** Route parameter :appNo. */
  readonly appNo = input.required<string>();
  readonly app = signal<ApplicationDetail | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly saving = signal(false);
  readonly decisions = DECISIONS;
  readonly paymentStatuses = PAYMENT_STATUSES.filter((p) => p !== 'Not Required');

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
  readonly canDecide = computed(() => {
    const c = this.app()?.can;
    return !!c && (c.chairman || c.secretary || c.payment || c.remarks);
  });

  readonly decideForm = this.fb.nonNullable.group({
    chairmanDecision: ['Pending' as Decision],
    secretaryDecision: ['Pending' as Decision],
    paymentStatus: ['Pending' as PaymentStatus],
    remarks: [''],
  });

  ionViewWillEnter(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.setApp(await this.apps.get(this.appNo()));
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

  private setApp(app: ApplicationDetail): void {
    this.app.set(app);
    this.decideForm.reset({
      chairmanDecision: (app.chairmanDecision as Decision) || 'Pending',
      secretaryDecision: (app.secretaryDecision as Decision) || 'Pending',
      paymentStatus: (app.paymentStatus as PaymentStatus) || 'Pending',
      remarks: app.remarks || '',
    });
  }

  fileLabel(file: ApplicationFile): string {
    const a = this.app();
    return formType(a?.type ?? '')?.files.find((f) => f.key === file.fieldKey)?.label ?? file.fieldKey;
  }

  async openFile(file: ApplicationFile): Promise<void> {
    const modal = await this.modals.create({
      component: FileViewerComponent,
      componentProps: { fileId: file.id },
    });
    await modal.present();
  }

  async saveDecision(): Promise<void> {
    const a = this.app();
    if (!a || this.saving()) return;
    const v = this.decideForm.getRawValue();
    const req: DecideRequest = { appNo: a.appNo };
    if (a.can.chairman && v.chairmanDecision !== a.chairmanDecision) req.chairmanDecision = v.chairmanDecision;
    if (a.can.secretary && v.secretaryDecision !== a.secretaryDecision) req.secretaryDecision = v.secretaryDecision;
    if (a.can.payment && v.paymentStatus !== a.paymentStatus) req.paymentStatus = v.paymentStatus;
    if (a.can.remarks && v.remarks.trim() !== (a.remarks || '')) req.remarks = v.remarks.trim();
    if (Object.keys(req).length === 1) {
      await this.toast(this.i18n.t('detail.nothingChanged'), 'medium');
      return;
    }
    this.saving.set(true);
    try {
      const before = a.finalStatus;
      const updated = await this.apps.decide(req);
      this.setApp(updated);
      const changed = before !== updated.finalStatus;
      await this.toast(
        changed ? this.i18n.t('detail.savedStatus', { status: this.i18n.t('status.' + updated.finalStatus) }) : this.i18n.t('common.saved'),
        'success',
      );
    } catch (err) {
      await this.toast(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'), 'danger');
    } finally {
      this.saving.set(false);
    }
  }

  private async toast(message: string, color: string): Promise<void> {
    const t = await this.toasts.create({ message, color, duration: 3000, position: 'top' });
    await t.present();
  }
}
