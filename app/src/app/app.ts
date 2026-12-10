import { Component, inject } from '@angular/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular/standalone';

import { TranslatePipe } from './core/i18n/translate.pipe';
import { AppUpdateService } from './core/pwa/app-update.service';

@Component({
  selector: 'app-root',
  imports: [IonApp, IonRouterOutlet, TranslatePipe],
  template: `
    <ion-app>
      @if (!updates.online()) {
        <div class="offline-bar" role="status" data-test="offline-bar">{{ 'pwa.offline' | t }}</div>
      }
      <ion-router-outlet></ion-router-outlet>
    </ion-app>
  `,
  styles: `
    .offline-bar {
      position: fixed;
      z-index: 30000;
      left: 50%;
      bottom: calc(72px + env(safe-area-inset-bottom));
      transform: translateX(-50%);
      max-width: calc(100% - 24px);
      padding: 8px 16px;
      border-radius: 999px;
      background: #2b2f36;
      color: #fff;
      font-size: 0.85rem;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);
      text-align: center;
    }
  `,
})
export class App {
  readonly updates = inject(AppUpdateService);

  constructor() {
    this.updates.start();
  }
}
