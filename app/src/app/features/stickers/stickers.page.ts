import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import {
  AlertController,
  IonBadge,
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonLabel,
  IonRefresher,
  IonRefresherContent,
  IonSearchbar,
  IonSegment,
  IonSegmentButton,
  IonSpinner,
  IonTitle,
  IonToolbar,
  RefresherCustomEvent,
  ToastController,
  ViewWillEnter,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { formatVehicle } from '../../core/society/formats';
import { StickerItem, StickersService } from './stickers.service';

/**
 * Supervisor screen: approved vehicle stickers. Shows only the flat and the
 * vehicle. "To issue" first; one tap marks a sticker as issued (with an
 * optional remark such as the sticker number).
 */
@Component({
  selector: 'app-stickers',
  imports: [
    DatePipe,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonRefresher,
    IonRefresherContent,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    IonBadge,
    IonSearchbar,
    IonButton,
    IonIcon,
    IonSpinner,
    TranslatePipe,
  ],
  templateUrl: './stickers.page.html',
  styleUrl: './stickers.page.scss',
})
export class StickersPage implements ViewWillEnter {
  private readonly stickers = inject(StickersService);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  private readonly i18n = inject(I18nService);

  readonly items = signal<StickerItem[]>([]);
  readonly tab = signal<'Pending' | 'Issued'>('Pending');
  readonly query = signal('');
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly busyAppNo = signal<string | null>(null);

  readonly pendingCount = computed(() => this.items().filter((i) => i.stickerStatus === 'Pending').length);
  readonly visible = computed(() => {
    const q = this.query().toUpperCase().replace(/[\s-]/g, '');
    return this.items().filter(
      (i) =>
        i.stickerStatus === this.tab() &&
        (!q || i.flatNo.replace('-', '').includes(q) || i.vehicleNumber.includes(q) || i.appNo.replace('-', '').includes(q)),
    );
  });

  ionViewWillEnter(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.items.set(await this.stickers.list());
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

  plate(item: StickerItem): string {
    return formatVehicle(item.vehicleNumber);
  }

  async markIssued(item: StickerItem): Promise<void> {
    const alert = await this.alerts.create({
      header: this.i18n.t('stickers.confirmTitle', { vehicle: this.plate(item) }),
      subHeader: `${item.flatNo} · ${item.vehicleType}`,
      inputs: [
        {
          name: 'remarks',
          type: 'text',
          placeholder: this.i18n.t('stickers.remarksHint'),
          attributes: { maxlength: 500, 'aria-label': this.i18n.t('stickers.remarks') },
        },
      ],
      buttons: [
        { text: this.i18n.t('common.cancel'), role: 'cancel' },
        { text: this.i18n.t('stickers.markIssued'), role: 'confirm' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss<{ values: { remarks: string } }>();
    if (role !== 'confirm') return;
    await this.save(item, 'Issued', (data?.values?.remarks ?? '').trim() || undefined, 'stickers.done');
  }

  async markPending(item: StickerItem): Promise<void> {
    await this.save(item, 'Pending', undefined, 'stickers.undone');
  }

  private async save(item: StickerItem, status: 'Pending' | 'Issued', remarks: string | undefined, doneKey: string): Promise<void> {
    this.busyAppNo.set(item.appNo);
    try {
      const updated = await this.stickers.update(item.appNo, status, remarks);
      this.items.set(this.items().map((i) => (i.appNo === updated.appNo ? updated : i)));
      const t = await this.toasts.create({ message: this.i18n.t(doneKey), duration: 2500, color: 'success', position: 'top' });
      await t.present();
    } catch (err) {
      const t = await this.toasts.create({
        message: err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'),
        duration: 3500,
        color: 'danger',
        position: 'top',
      });
      await t.present();
    } finally {
      this.busyAppNo.set(null);
    }
  }
}
