import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonButton, IonIcon } from '@ionic/angular/standalone';

import { TranslatePipe } from '../core/i18n/translate.pipe';
import { SessionStore } from '../core/session/session.store';

/**
 * Calm notice for records that failed the integrity check (a row edited by
 * hand in the Sheet). Residents get plain words and reassurance; the admin
 * gets a button straight to the integrity scan.
 */
@Component({
  selector: 'app-integrity-notice',
  imports: [IonButton, IonIcon, RouterLink, TranslatePipe],
  template: `
    @if (count() > 0) {
      <aside class="integrity" role="status" data-test="integrity-notice">
        <span class="badge" aria-hidden="true">
          <ion-icon name="shield-checkmark-outline"></ion-icon>
        </span>
        <div class="text">
          <strong>{{ (isAdmin() ? 'integrity.titleAdmin' : 'integrity.title') | t: { n: count() } }}</strong>
          <p>{{ (isAdmin() ? 'integrity.bodyAdmin' : 'integrity.body.' + kind()) | t: { n: count() } }}</p>
          @if (isAdmin()) {
            <ion-button size="small" fill="outline" color="warning" routerLink="/admin/system" data-test="integrity-open-scan">
              {{ 'integrity.openScan' | t }}
            </ion-button>
          }
        </div>
      </aside>
    }
  `,
  styles: `
    .integrity {
      display: flex;
      gap: 14px;
      align-items: flex-start;
      margin: 12px 0 16px;
      padding: 14px 16px;
      border-radius: 16px;
      background: #fff8e6;
      border: 1px solid #f1d9a0;
      border-left: 5px solid var(--ion-color-warning);
      color: #4a3a12;
    }
    .badge {
      flex: none;
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: 12px;
      background: #fde9b8;
      color: var(--ion-color-warning);
      font-size: 22px;
    }
    .text { min-width: 0; }
    strong { display: block; font-size: 1rem; margin-bottom: 2px; }
    p { margin: 0; font-size: 0.9rem; line-height: 1.4; }
    ion-button { margin: 10px 0 0; --border-radius: 10px; }
  `,
})
export class IntegrityNoticeComponent {
  private readonly session = inject(SessionStore);

  readonly count = input.required<number>();
  /** 'payments' or 'records' — only changes the resident wording. */
  readonly kind = input<'payments' | 'records'>('payments');

  readonly isAdmin = computed(() => this.session.role() === 'admin');
}
