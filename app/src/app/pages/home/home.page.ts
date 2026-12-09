import { Component, inject } from '@angular/core';
import {
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { SessionStore } from '../../core/session/session.store';

@Component({
  selector: 'app-home',
  imports: [IonHeader, IonToolbar, IonTitle, IonContent, IonCard, IonCardContent, TranslatePipe],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ 'nav.home' | t }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <main class="page-narrow">
        @if (user(); as u) {
          <ion-card>
            <ion-card-content>
              <h1>{{ 'home.welcome' | t: { name: u.name } }}</h1>
              <p>{{ 'home.role' | t: { role: ('role.' + u.role | t) } }}</p>
              <p>{{ 'home.intro' | t }}</p>
            </ion-card-content>
          </ion-card>
        }
      </main>
    </ion-content>
  `,
  styles: `
    h1 { font-size: 1.4rem; color: var(--ion-color-primary); margin: 0 0 8px; }
    p { font-size: 1.05rem; }
  `,
})
export class HomePage {
  readonly user = inject(SessionStore).user;
}
