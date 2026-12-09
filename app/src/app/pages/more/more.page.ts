import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { navForRole, splitForTabs } from '../../core/nav/nav-items';
import { SessionStore } from '../../core/session/session.store';

/** Phone/tablet: navigation items that do not fit in the bottom tab bar. */
@Component({
  selector: 'app-more',
  imports: [IonHeader, IonToolbar, IonTitle, IonContent, IonList, IonItem, IonIcon, IonLabel, RouterLink, TranslatePipe],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ 'more.title' | t }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <ion-list class="page-narrow">
        @for (item of items(); track item.id) {
          <ion-item button [routerLink]="item.path">
            <ion-icon slot="start" [name]="item.icon" aria-hidden="true"></ion-icon>
            <ion-label>{{ item.labelKey | t }}</ion-label>
          </ion-item>
        }
      </ion-list>
    </ion-content>
  `,
})
export class MorePage {
  private readonly session = inject(SessionStore);
  readonly items = computed(() => splitForTabs(navForRole(this.session.role())).overflow);
}
