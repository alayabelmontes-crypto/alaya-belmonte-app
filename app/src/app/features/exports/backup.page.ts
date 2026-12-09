import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AlertController,
  IonBackButton,
  IonButton,
  IonButtons,
  IonCheckbox,
  IonContent,
  IonHeader,
  IonIcon,
  IonProgressBar,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { BackupResult, ExportCancelled, ExportService, Progress } from './export.service';

/**
 * Admin: download a full backup as a ZIP (Excel workbook, JSON data and,
 * optionally, every document). The data is decrypted, so the admin
 * confirms first and is told how to keep the file safe.
 */
@Component({
  selector: 'app-backup',
  imports: [FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonButton, IonIcon, IonCheckbox, IonProgressBar, TranslatePipe],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/admin"></ion-back-button></ion-buttons>
        <ion-title>{{ 'backup.title' | t }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <main class="page-narrow wrap">
        <section class="surface card">
          <h2><ion-icon name="archive-outline" aria-hidden="true"></ion-icon>{{ 'backup.heading' | t }}</h2>
          <p>{{ 'backup.intro' | t }}</p>
          <ul>
            <li>{{ 'backup.has.excel' | t }}</li>
            <li>{{ 'backup.has.json' | t }}</li>
            <li>{{ 'backup.has.docs' | t }}</li>
          </ul>
          <div class="warn" role="note">
            <ion-icon name="warning-outline" aria-hidden="true"></ion-icon>
            <span>{{ 'backup.warning' | t }}</span>
          </div>
          <ion-checkbox [(ngModel)]="includeDocuments" labelPlacement="end" justify="start" [disabled]="running()" data-field="backup-docs">
            {{ 'backup.includeDocs' | t }}
          </ion-checkbox>
          <p class="hint">{{ 'backup.docsHint' | t }}</p>

          @if (running()) {
            <div class="progress" aria-live="polite">
              <p>{{ progressText() }}</p>
              <ion-progress-bar [value]="fraction()" [type]="fraction() === null ? 'indeterminate' : 'determinate'"></ion-progress-bar>
              <p class="hint">{{ 'backup.keepOpen' | t }}</p>
            </div>
            <ion-button expand="block" fill="outline" color="danger" (click)="cancel()" data-test="backup-cancel">{{ 'backup.stop' | t }}</ion-button>
          } @else {
            <ion-button expand="block" (click)="start()" data-test="backup-start">
              <ion-icon slot="start" name="download-outline" aria-hidden="true"></ion-icon>
              {{ 'backup.download' | t }}
            </ion-button>
          }

          @if (result(); as r) {
            <p class="ok" role="status" data-test="backup-done">
              {{ 'backup.done' | t: { file: r.fileName, size: sizeText(r.bytes), docs: r.documents } }}
            </p>
            @if (r.documentErrors) {
              <p class="error">{{ 'backup.docErrors' | t: { n: r.documentErrors } }}</p>
            }
          }
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
        </section>
        <section class="surface card">
          <h2><ion-icon name="lock-closed-outline" aria-hidden="true"></ion-icon>{{ 'backup.keysTitle' | t }}</h2>
          <p>{{ 'backup.keys' | t }}</p>
        </section>
      </main>
    </ion-content>
  `,
  styles: `
    .wrap { display: flex; flex-direction: column; gap: 14px; }
    .card { padding: 18px; }
    h2 { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; font-size: 1.1rem; color: var(--ion-color-primary); }
    ul { margin: 0 0 12px; padding-left: 20px; line-height: 1.6; }
    .warn {
      display: flex; gap: 10px; align-items: flex-start; padding: 12px; margin: 0 0 14px;
      border-radius: 12px; background: #fdf1d8; color: #6b4600;
      ion-icon { font-size: 1.4rem; flex: none; }
    }
    .hint { font-size: 0.85rem; color: var(--ion-color-medium-shade); margin: 4px 0 14px; }
    .progress { margin: 8px 0; p { margin: 0 0 6px; } }
    .ok { color: var(--ion-color-success-shade); font-weight: 600; }
    .error { color: var(--ion-color-danger); }
  `,
})
export class BackupPage {
  private readonly exports = inject(ExportService);
  private readonly i18n = inject(I18nService);
  private readonly alerts = inject(AlertController);

  includeDocuments = true;
  readonly running = signal(false);
  readonly progress = signal<Progress | null>(null);
  readonly result = signal<BackupResult | null>(null);
  readonly error = signal<string | null>(null);
  private stop = false;

  readonly fraction = computed(() => {
    const p = this.progress();
    return p && p.total > 0 ? Math.min(1, p.done / p.total) : null;
  });
  readonly progressText = computed(() => {
    const p = this.progress();
    if (!p) return this.i18n.t('backup.starting');
    return this.i18n.t(p.step) + (p.total > 1 ? ` (${p.done} / ${p.total})` : '');
  });

  async start(): Promise<void> {
    const alert = await this.alerts.create({
      header: this.i18n.t('backup.confirmTitle'),
      message: this.i18n.t('backup.confirm'),
      buttons: [
        { text: this.i18n.t('common.cancel'), role: 'cancel' },
        { text: this.i18n.t('backup.confirmYes'), role: 'confirm' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'confirm') return;

    this.running.set(true);
    this.stop = false;
    this.error.set(null);
    this.result.set(null);
    this.progress.set(null);
    try {
      this.result.set(await this.exports.backup(this.includeDocuments, (p) => this.progress.set(p), () => this.stop));
    } catch (err) {
      if (err instanceof ExportCancelled) {
        this.error.set(this.i18n.t('backup.stopped'));
      } else {
        console.error(err);
        this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('backup.failed'));
      }
    } finally {
      this.running.set(false);
    }
  }

  cancel(): void {
    this.stop = true;
  }

  sizeText(bytes: number): string {
    return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
}
