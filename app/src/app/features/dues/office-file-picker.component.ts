import { Component, inject, input, model, signal } from '@angular/core';
import { IonButton, IonIcon, IonSpinner } from '@ionic/angular/standalone';

import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { PreparedFile } from '../applications/application.model';
import { FilePrepError, prepareFile } from '../applications/file-prep';

/**
 * Optional file the office adds to a payment (bank statement, cash book page,
 * cheque photo): a photo or PDF, compressed in the browser. Uploaded by the
 * parent when the payment is saved.
 */
@Component({
  selector: 'app-office-file-picker',
  imports: [IonButton, IonIcon, IonSpinner, TranslatePipe],
  template: `
    @if (file(); as f) {
      <div class="picked">
        @if (f.previewUrl) {
          <img [src]="f.previewUrl" alt="" />
        } @else {
          <ion-icon name="document-outline" aria-hidden="true"></ion-icon>
        }
        <span class="name">{{ f.name }}</span>
        <ion-button fill="clear" color="danger" size="small" (click)="remove()" [attr.aria-label]="'pay.removeProof' | t">
          <ion-icon slot="icon-only" name="close-outline" aria-hidden="true"></ion-icon>
        </ion-button>
      </div>
    } @else {
      <label class="add" [class.disabled]="disabled()">
        <input type="file" accept="image/*,application/pdf" (change)="choose($event)" [disabled]="disabled()" [attr.data-field]="field()" />
        @if (preparing()) {
          <ion-spinner name="crescent"></ion-spinner>
        } @else {
          <ion-icon name="attach-outline" aria-hidden="true"></ion-icon>
        }
        <span>
          {{ 'office.addFile' | t }} <em>{{ 'office.optional' | t }}</em>
          <small>{{ 'office.fileHelp' | t }}</small>
        </span>
      </label>
    }
    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }
  `,
  styles: `
    :host { display: block; }
    .add { position: relative; display: flex; align-items: center; gap: 10px; padding: 10px 14px; border: 1.5px dashed #b0b7c3; border-radius: 12px; background: #fff; cursor: pointer; font-weight: 600; color: var(--ion-color-primary-shade); }
    .add:focus-within { outline: 3px solid var(--ion-color-primary); outline-offset: 2px; }
    .add.disabled { opacity: 0.6; cursor: default; }
    .add input { position: absolute; width: 1px; height: 1px; opacity: 0; }
    .add ion-icon { font-size: 1.3rem; flex: none; }
    .add span { display: flex; flex-direction: column; }
    .add em { font-style: normal; font-weight: 500; color: var(--ion-color-medium-shade); }
    .add small { font-weight: 400; font-size: 0.78rem; color: var(--ion-color-medium-shade); }
    .picked { display: flex; align-items: center; gap: 10px; padding: 6px 8px; border-radius: 12px; background: #fff; border: 1px solid #d5dce6; }
    .picked img { width: 44px; height: 44px; object-fit: cover; border-radius: 8px; }
    .picked ion-icon { font-size: 1.5rem; }
    .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .error { color: var(--ion-color-danger); margin: 4px 0 0; font-size: 0.85rem; }
  `,
})
export class OfficeFilePickerComponent {
  private readonly i18n = inject(I18nService);

  /** The chosen file (null = none). */
  readonly file = model<PreparedFile | null>(null);
  readonly disabled = input(false);
  readonly field = input('office-file');
  readonly preparing = signal(false);
  readonly error = signal<string | null>(null);

  async choose(event: Event): Promise<void> {
    const el = event.target as HTMLInputElement;
    const picked = el.files?.[0];
    el.value = '';
    if (!picked) return;
    this.preparing.set(true);
    this.error.set(null);
    try {
      this.file.set(await prepareFile(picked, ['image', 'pdf']));
    } catch (err) {
      this.error.set(this.i18n.t(err instanceof FilePrepError ? err.key : 'apply.file.unreadable'));
    } finally {
      this.preparing.set(false);
    }
  }

  remove(): void {
    const f = this.file();
    if (f?.previewUrl) URL.revokeObjectURL(f.previewUrl);
    this.file.set(null);
  }
}
