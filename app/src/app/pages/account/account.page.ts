import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { I18nService, LANGUAGES, Language } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { SessionStore } from '../../core/session/session.store';

@Component({
  selector: 'app-account',
  imports: [
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonList,
    IonItem,
    IonLabel,
    IonSelect,
    IonSelectOption,
    IonButton,
    IonIcon,
    TranslatePipe,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ 'account.title' | t }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <main class="page-narrow">
        @if (user(); as u) {
          <ion-list inset="true">
            <ion-item>
              <ion-label>
                <p>{{ 'account.name' | t }}</p>
                <h2>{{ u.name }}</h2>
              </ion-label>
            </ion-item>
            <ion-item>
              <ion-label>
                <p>{{ 'account.email' | t }}</p>
                <h2>{{ u.email }}</h2>
              </ion-label>
            </ion-item>
            @if (u.flatNo) {
              <ion-item>
                <ion-label>
                  <p>{{ 'account.flat' | t }}</p>
                  <h2>{{ u.flatNo }}</h2>
                </ion-label>
              </ion-item>
            }
            <ion-item>
              <ion-label>
                <p>{{ 'account.role' | t }}</p>
                <h2>{{ 'role.' + u.role | t }}</h2>
              </ion-label>
            </ion-item>
            <ion-item>
              <ion-select
                [label]="'account.language' | t"
                labelPlacement="stacked"
                interface="popover"
                [value]="language()"
                (ionChange)="setLanguage($event.detail.value)"
              >
                @for (lang of languages; track lang) {
                  <ion-select-option [value]="lang">{{ 'lang.' + lang | t }}</ion-select-option>
                }
              </ion-select>
            </ion-item>
          </ion-list>
        }
        <div class="ion-padding">
          <ion-button expand="block" color="danger" fill="outline" (click)="signOut()">
            <ion-icon slot="start" name="log-out-outline" aria-hidden="true"></ion-icon>
            {{ 'account.signOut' | t }}
          </ion-button>
        </div>
      </main>
    </ion-content>
  `,
})
export class AccountPage {
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly i18n = inject(I18nService);

  readonly user = this.session.user;
  readonly language = this.i18n.language;
  readonly languages = LANGUAGES;

  setLanguage(lang: Language): void {
    this.i18n.setLanguage(lang);
  }

  async signOut(): Promise<void> {
    this.session.clear();
    await this.router.navigateByUrl('/login');
  }
}
