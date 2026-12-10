import { DestroyRef, Injectable, NgZone, inject, signal } from '@angular/core';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { ToastController } from '@ionic/angular/standalone';
import { filter } from 'rxjs';

import { I18nService } from '../i18n/i18n.service';

const CHECK_EVERY_MS = 30 * 60 * 1000;
/** A new version found this soon after the app opened is switched to without asking. */
const AUTO_RELOAD_WINDOW_MS = 45 * 1000;

/**
 * Installed web app: looks for a new version on start, every 30 minutes and
 * when the app comes back to the screen, then offers "Reload" so nobody
 * keeps running an old version. Also tracks whether the device is online.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  private readonly sw = inject(SwUpdate);
  private readonly toasts = inject(ToastController);
  private readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly zone = inject(NgZone);
  private offered = false;
  private started = false;
  private startedAt = Date.now();

  readonly online = signal(typeof navigator === 'undefined' ? true : navigator.onLine);

  start(): void {
    if (this.started) return;
    this.started = true;
    this.startedAt = Date.now();
    const setOnline = () => this.online.set(navigator.onLine);
    window.addEventListener('online', setOnline);
    window.addEventListener('offline', setOnline);
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('online', setOnline);
      window.removeEventListener('offline', setOnline);
    });

    if (!this.sw.isEnabled) {
      return;
    }
    const sub = this.sw.versionUpdates
      .pipe(filter((e): e is VersionReadyEvent => e.type === 'VERSION_READY'))
      .subscribe(() => (this.safeToReloadNow() ? this.reload() : void this.offerReload()));
    const unrecoverable = this.sw.unrecoverable.subscribe(() => document.location.reload());
    const check = () => {
      if (navigator.onLine) void this.sw.checkForUpdate().catch(() => undefined);
    };
    // Outside Angular, so the timer does not keep the app "busy" (the service worker registers once it is idle).
    const timer = this.zone.runOutsideAngular(() => setInterval(() => this.zone.run(check), CHECK_EVERY_MS));
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    this.destroyRef.onDestroy(() => {
      sub.unsubscribe();
      unrecoverable.unsubscribe();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    });
  }

  private async offerReload(): Promise<void> {
    if (this.offered) return;
    this.offered = true;
    const toast = await this.toasts.create({
      message: this.i18n.t('pwa.updateReady'),
      position: 'bottom',
      color: 'primary',
      cssClass: 'update-toast',
      buttons: [
        { text: this.i18n.t('pwa.reload'), role: 'reload', handler: () => this.reload() },
        { text: this.i18n.t('pwa.later'), role: 'cancel' },
      ],
    });
    await toast.present();
    const { role } = await toast.onDidDismiss();
    if (role !== 'reload') this.offered = false;
  }

  /**
   * Just opened (the service worker registers up to 30 s after start) or not
   * on screen, and nothing is being typed or open in a dialog: switch to the
   * new version at once, so nobody keeps using an old one by mistake.
   */
  private safeToReloadNow(): boolean {
    if (document.visibilityState === 'hidden') return true;
    if (Date.now() - this.startedAt > AUTO_RELOAD_WINDOW_MS) return false;
    const active = document.activeElement;
    const typing = !!active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || (active as HTMLElement).isContentEditable);
    return !typing && !document.querySelector('ion-modal.show-modal, ion-alert, ion-action-sheet');
  }

  private reload(): void {
    void this.sw.activateUpdate().finally(() => document.location.reload());
  }
}
