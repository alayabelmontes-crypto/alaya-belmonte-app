import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import {
  AlertController,
  IonBackButton,
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  IonChip,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonLabel,
  IonList,
  IonModal,
  IonNote,
  IonRefresher,
  IonRefresherContent,
  IonSegment,
  IonSegmentButton,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToggle,
  IonToolbar,
  ToastController,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { AdminUsersService, AuthService } from '../../core/auth/auth.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { ROLES, Role, UserStatus } from '../../core/models/role';
import { AdminUser } from '../../core/models/session-user';
import { EMAIL_PATTERN, NAME_PATTERN, flatValidator } from '../../core/society/formats';
import { FlatPickerComponent } from '../../shared/flat-picker.component';

type Filter = UserStatus | 'all';

@Component({
  selector: 'app-admin-users',
  imports: [
    ReactiveFormsModule,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonBackButton,
    IonContent,
    IonRefresher,
    IonRefresherContent,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    IonList,
    IonItem,
    IonChip,
    IonNote,
    IonIcon,
    IonSpinner,
    IonButton,
    IonModal,
    IonSelect,
    IonSelectOption,
    IonInput,
    IonToggle,
    IonCard,
    IonCardHeader,
    IonCardTitle,
    IonCardContent,
    FlatPickerComponent,
    TranslatePipe,
  ],
  templateUrl: './admin-users.page.html',
  styleUrl: './admin-users.page.scss',
})
export class AdminUsersPage implements OnInit {
  private readonly admin = inject(AdminUsersService);
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(I18nService);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);

  readonly roles = ROLES;
  readonly filter = signal<Filter>('pending');
  readonly users = signal<AdminUser[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly selected = signal<AdminUser | null>(null);
  readonly busy = signal(false);

  readonly visible = computed(() => {
    const f = this.filter();
    return this.users().filter((u) => u.tampered || f === 'all' || u.status === f);
  });

  readonly editForm = this.fb.nonNullable.group({
    role: ['resident' as Role],
    flatNo: ['', [flatValidator]],
    occupancy: ['' as '' | 'Owner' | 'Tenant'],
  });

  readonly addForm = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.pattern(EMAIL_PATTERN)]],
    role: ['resident' as Role, Validators.required],
    name: ['', [Validators.pattern(NAME_PATTERN)]],
    flatNo: ['', [flatValidator]],
  });

  readonly transferForm = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.pattern(EMAIL_PATTERN)]],
    removeMe: [false],
  });

  ngOnInit(): void {
    void this.load();
  }

  async load(event?: CustomEvent): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.users.set(await this.admin.list());
    } catch (err) {
      this.error.set(this.message(err));
    } finally {
      this.loading.set(false);
      (event?.target as HTMLIonRefresherElement | undefined)?.complete();
    }
  }

  setFilter(value: unknown): void {
    this.filter.set((value as Filter) ?? 'pending');
  }

  open(user: AdminUser): void {
    if (user.tampered) {
      return;
    }
    this.selected.set(user);
    this.editForm.reset({ role: user.role ?? 'resident', flatNo: user.flatNo || user.requestedFlatNo || '', occupancy: user.occupancy || '' });
  }

  close(): void {
    this.selected.set(null);
  }

  /** Saves role / flat / owner-tenant, optionally with a new status. */
  async save(status?: UserStatus, forceLogout = false): Promise<void> {
    const user = this.selected();
    if (!user || this.editForm.invalid) {
      return;
    }
    const { role, flatNo, occupancy } = this.editForm.getRawValue();
    const change: Parameters<AdminUsersService['update']>[0] = { userId: user.id };
    if (role !== user.role) change.role = role;
    if (flatNo && flatNo.toUpperCase() !== user.flatNo) change.flatNo = flatNo;
    if (occupancy && occupancy !== user.occupancy) change.occupancy = occupancy;
    if (status && status !== user.status) change.status = status;
    if (forceLogout) change.forceLogout = true;
    if (Object.keys(change).length === 1) {
      this.close();
      return;
    }
    await this.run(async () => {
      const updated = await this.admin.update(change);
      this.users.update((list) => list.map((u) => (u.id === updated.id ? updated : u)));
      this.close();
      await this.toast(this.i18n.t('admin.users.updated'));
    });
  }

  async add(): Promise<void> {
    if (this.addForm.invalid) {
      this.addForm.markAllAsTouched();
      return;
    }
    const v = this.addForm.getRawValue();
    await this.run(async () => {
      const user = await this.admin.add({
        email: v.email.trim().toLowerCase(),
        role: v.role,
        ...(v.name ? { name: v.name } : {}),
        ...(v.flatNo ? { flatNo: v.flatNo } : {}),
      });
      this.users.update((list) => [user, ...list]);
      this.addForm.reset({ email: '', role: 'resident', name: '', flatNo: '' });
      await this.toast(this.i18n.t('admin.users.added'));
    });
  }

  async transfer(): Promise<void> {
    if (this.transferForm.invalid) {
      this.transferForm.markAllAsTouched();
      return;
    }
    const { email, removeMe } = this.transferForm.getRawValue();
    const target = email.trim().toLowerCase();
    const alert = await this.alerts.create({
      header: this.i18n.t('admin.transfer.title'),
      message: this.i18n.t(removeMe ? 'admin.transfer.confirmRemove' : 'admin.transfer.confirm', { email: target }),
      buttons: [
        { text: this.i18n.t('common.cancel'), role: 'cancel' },
        { text: this.i18n.t('admin.transfer.button'), role: 'confirm' },
      ],
    });
    await alert.present();
    if ((await alert.onDidDismiss()).role !== 'confirm') {
      return;
    }
    await this.run(async () => {
      const res = await this.admin.transferAdmin(target, removeMe);
      await this.toast(this.i18n.t('admin.transfer.done', { email: target }));
      if (res.removedSelf) {
        await this.auth.logout();
        await this.router.navigateByUrl('/login');
        return;
      }
      this.transferForm.reset({ email: '', removeMe: false });
      await this.load();
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await action();
    } catch (err) {
      await this.toast(this.message(err), true);
    } finally {
      this.busy.set(false);
    }
  }

  private message(err: unknown): string {
    return err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic');
  }

  private async toast(message: string, isError = false): Promise<void> {
    const toast = await this.toasts.create({
      message,
      duration: isError ? 5000 : 2500,
      color: isError ? 'danger' : 'success',
      position: 'top',
    });
    await toast.present();
  }
}
