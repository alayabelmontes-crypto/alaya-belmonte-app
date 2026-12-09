import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonIcon,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { APPLICATION_TYPES, formType } from '../../features/applications/form-config';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { COMMITTEE_ROLES } from '../../core/models/role';
import { SessionStore } from '../../core/session/session.store';

@Component({
  selector: 'app-home',
  imports: [IonHeader, IonToolbar, IonTitle, IonContent, IonCard, IonCardContent, IonIcon, IonButton, RouterLink, TranslatePipe],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ 'nav.home' | t }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <main class="page-narrow">
        @if (user(); as u) {
          <h1>{{ 'home.welcome' | t: { name: u.name } }}</h1>
          <p class="role">{{ 'home.role' | t: { role: ('role.' + u.role | t) } }}@if (u.flatNo) { · {{ 'account.flat' | t }} {{ u.flatNo }} }</p>

          @if (isResident()) {
            <h2>{{ 'home.services' | t }}</h2>
            <div class="tiles">
              @for (s of services; track s.type) {
                <a class="tile" [routerLink]="['/apply', s.type]">
                  <ion-icon [name]="s.icon" aria-hidden="true"></ion-icon>
                  <span class="label">{{ s.label }}</span>
                  <span class="desc">{{ s.description }}</span>
                </a>
              }
            </div>
            <ion-button expand="block" fill="outline" routerLink="/my-applications">
              {{ 'home.myApplications' | t }}
            </ion-button>
          } @else if (isCommittee()) {
            <ion-card>
              <ion-card-content>
                <p>{{ 'home.committeeIntro' | t }}</p>
                <div class="actions">
                  <ion-button routerLink="/applications" [queryParams]="{ status: 'Pending' }">
                    {{ 'home.pending' | t }}
                  </ion-button>
                  <ion-button fill="outline" routerLink="/applications">{{ 'home.allApplications' | t }}</ion-button>
                </div>
              </ion-card-content>
            </ion-card>
          } @else {
            <ion-card>
              <ion-card-content>
                <p>{{ 'home.intro' | t }}</p>
              </ion-card-content>
            </ion-card>
          }
        }
      </main>
    </ion-content>
  `,
  styles: `
    h1 { font-size: 1.4rem; color: var(--ion-color-primary); margin: 0 0 4px; }
    h2 { font-size: 1.1rem; margin: 20px 0 12px; }
    .role { color: var(--ion-color-medium-shade); margin: 0; }
    p { font-size: 1.05rem; }
    .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .tile {
      display: flex; flex-direction: column; gap: 6px; padding: 16px; min-height: 140px;
      border-radius: 12px; background: #fff; border: 1px solid var(--ion-color-light-shade);
      box-shadow: 0 1px 3px rgba(23, 54, 93, 0.12); text-decoration: none; color: var(--ion-text-color);
    }
    .tile:active { background: var(--ion-color-light); }
    .tile ion-icon { font-size: 32px; color: var(--ion-color-primary); }
    .tile .label { font-weight: 700; font-size: 1.02rem; color: var(--ion-color-primary); }
    .tile .desc { font-size: 0.88rem; color: var(--ion-color-medium-shade); }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
  `,
})
export class HomePage {
  private readonly session = inject(SessionStore);
  readonly user = this.session.user;
  readonly isResident = computed(() => this.session.role() === 'resident');
  readonly isCommittee = computed(() => COMMITTEE_ROLES.includes(this.session.role() ?? 'resident'));
  readonly services = APPLICATION_TYPES.map((type) => ({ type, ...formType(type)! }));
}
