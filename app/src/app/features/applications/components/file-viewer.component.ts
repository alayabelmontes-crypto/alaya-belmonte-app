import { Component, ElementRef, Input, OnDestroy, OnInit, ViewChild, inject, signal } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ModalController,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../../core/api/api.service';
import { TranslatePipe } from '../../../core/i18n/translate.pipe';
import { ApplicationsService } from '../applications.service';

/** Largest PDF page count drawn (society documents are short). */
const MAX_PDF_PAGES = 20;

/**
 * In-app document viewer, opened as a modal. The document is fetched with a
 * one-time token and decrypted by the server. Photos are shown from a blob:
 * URL that is revoked when the viewer closes. PDFs are drawn page by page
 * with pdf.js (phones have no built-in PDF viewer inside an app page), so
 * the file is never saved to the device. No Drive link is ever used.
 */
@Component({
  selector: 'app-file-viewer',
  imports: [IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonSpinner, IonIcon, TranslatePipe],
  template: `
    <ion-header>
      <ion-toolbar color="primary">
        <ion-title>{{ name() || ('viewer.title' | t) }}</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="close()">{{ 'common.close' | t }}</ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      @if (loading()) {
        <div class="center"><ion-spinner name="crescent"></ion-spinner><p>{{ 'viewer.loading' | t }}</p></div>
      } @else if (error()) {
        <div class="center error" role="alert">
          <ion-icon name="alert-circle-outline" aria-hidden="true"></ion-icon>
          <p>{{ error() }}</p>
        </div>
      } @else if (kind() === 'image') {
        <div class="image-wrap"><img [src]="safeUrl()" [alt]="name()" /></div>
      } @else if (kind() === 'pdf') {
        <div class="pages" #pages [attr.aria-label]="name()"></div>
        @if (pageCount() > 0) {
          <p class="page-count">{{ 'viewer.pages' | t: { count: pageCount() } }}</p>
        }
      }
    </ion-content>
  `,
  styles: `
    .center { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; padding: 24px; text-align: center; }
    .error { color: var(--ion-color-danger); }
    .error ion-icon { font-size: 48px; }
    .image-wrap { display: flex; justify-content: center; padding: 8px; }
    img { max-width: 100%; height: auto; }
    .pages { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 12px 8px; background: #e9edf2; }
    .pages ::ng-deep canvas { max-width: 100%; height: auto !important; background: #fff; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25); }
    .page-count { text-align: center; color: var(--ion-color-medium-shade); }
  `,
})
export class FileViewerComponent implements OnInit, OnDestroy {
  private readonly apps = inject(ApplicationsService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly modals = inject(ModalController);

  /** Set through the modal's componentProps (a plain @Input: Ionic assigns it as a property). */
  @Input() fileId = '';
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly name = signal('');
  readonly kind = signal<'image' | 'pdf' | null>(null);
  readonly safeUrl = signal<SafeResourceUrl | null>(null);
  readonly pageCount = signal(0);
  @ViewChild('pages') pagesEl?: ElementRef<HTMLDivElement>;
  private objectUrl: string | null = null;
  /** pdf.js loading task; destroying it ends the worker and frees memory. */
  private pdfTask: { destroy(): Promise<void> } | null = null;
  private closed = false;

  async ngOnInit(): Promise<void> {
    try {
      const file = await this.apps.openFile(this.fileId);
      this.name.set(file.name);
      if (file.mimeType === 'application/pdf') {
        this.kind.set('pdf');
        this.loading.set(false);
        await this.renderPdf(await file.blob.arrayBuffer());
      } else {
        this.objectUrl = URL.createObjectURL(file.blob);
        // Safe: a blob: URL created here from bytes the server checked (type and signature).
        this.safeUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(this.objectUrl));
        this.kind.set('image');
      }
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : 'Could not open the document.');
    } finally {
      this.loading.set(false);
    }
  }

  /** Draws each page on a canvas. pdf.js is loaded only when a PDF is opened. */
  private async renderPdf(data: ArrayBuffer): Promise<void> {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('assets/pdfjs/pdf.worker.min.mjs', document.baseURI).href;
    // No scripting, no external fonts or links: the PDF is only drawn.
    const task = pdfjs.getDocument({ data: new Uint8Array(data), enableXfa: false });
    this.pdfTask = task;
    const doc = await task.promise;
    this.pageCount.set(doc.numPages);
    await new Promise((r) => setTimeout(r));
    const host = this.pagesEl?.nativeElement;
    if (!host) return;
    const width = Math.min(host.clientWidth || window.innerWidth, 1000) - 16;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PDF_PAGES) && !this.closed; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (width / base.width) * ratio });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = Math.floor(viewport.width / ratio) + 'px';
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `Page ${n}`);
      host.appendChild(canvas);
      await page.render({ canvas, viewport }).promise;
    }
  }

  close(): void {
    void this.modals.dismiss();
  }

  ngOnDestroy(): void {
    this.closed = true;
    void this.pdfTask?.destroy();
    this.pdfTask = null;
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }
}
