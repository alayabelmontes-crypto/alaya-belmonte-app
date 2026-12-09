import { Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { SessionStore } from '../../core/session/session.store';

@Component({
  selector: 'app-pending',
  imports: [IonHeader, IonToolbar, IonTitle, IonContent, IonButton, IonIcon, TranslatePipe],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ 'app.name' | t }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <main class="page-narrow ion-text-center" role="status">
        <ion-icon name="hourglass-outline" class="big" aria-hidden="true"></ion-icon>
        @if (blocked()) {
          <h1>{{ 'pending.blocked' | t }}</h1>
        } @else {
          <h1>{{ 'pending.title' | t }}</h1>
          <p>{{ 'pending.body' | t }}</p>
        }
        <ion-button (click)="signOut()">
          <ion-icon slot="start" name="log-out-outline" aria-hidden="true"></ion-icon>
          {{ 'pending.signOut' | t }}
        </ion-button>
      </main>
    </ion-content>
  `,
  styles: `
    .big { font-size: 64px; color: var(--ion-color-secondary); margin-top: 32px; }
    h1 { font-size: 1.4rem; color: var(--ion-color-primary); }
    p { font-size: 1.05rem; line-height: 1.5; }
  `,
})
export class PendingPage {
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);

  readonly blocked = computed(() => this.session.user()?.status === 'blocked');

  async signOut(): Promise<void> {
    this.session.clear();
    await this.router.navigateByUrl('/login');
  }
}
