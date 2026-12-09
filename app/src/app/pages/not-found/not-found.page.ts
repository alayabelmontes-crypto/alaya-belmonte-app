import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonButton, IonContent, IonHeader, IonTitle, IonToolbar } from '@ionic/angular/standalone';

import { TranslatePipe } from '../../core/i18n/translate.pipe';

@Component({
  selector: 'app-not-found',
  imports: [IonHeader, IonToolbar, IonTitle, IonContent, IonButton, RouterLink, TranslatePipe],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ 'app.name' | t }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <main class="page-narrow ion-text-center">
        <h1>{{ 'notFound.title' | t }}</h1>
        <p>{{ 'notFound.body' | t }}</p>
        <ion-button routerLink="/home">{{ 'notFound.home' | t }}</ion-button>
      </main>
    </ion-content>
  `,
})
export class NotFoundPage {}
