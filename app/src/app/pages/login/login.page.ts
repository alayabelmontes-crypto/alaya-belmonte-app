import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardSubtitle,
  IonCardTitle,
  IonContent,
  IonHeader,
  IonIcon,
  IonText,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { environment } from '../../../environments/environment';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { ROLES, Role } from '../../core/models/role';
import { SessionStore } from '../../core/session/session.store';

@Component({
  selector: 'app-login',
  imports: [
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonCard,
    IonCardHeader,
    IonCardTitle,
    IonCardSubtitle,
    IonCardContent,
    IonButton,
    IonIcon,
    IonText,
    TranslatePipe,
  ],
  templateUrl: './login.page.html',
  styleUrl: './login.page.scss',
})
export class LoginPage {
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);

  readonly configured = environment.googleClientId !== '' && environment.apiUrl !== '';
  readonly devPreview = environment.devPreview && !environment.production;
  readonly roles = ROLES;

  /**
   * Development only: shows the shell for a role with sample (non-real) data.
   * No API call is made and no data is accessible.
   */
  async preview(role: Role): Promise<void> {
    if (!this.devPreview) {
      return;
    }
    this.session.setUser({
      name: 'Preview User',
      email: 'preview@example.invalid',
      role,
      status: 'approved',
      flatNo: role === 'resident' ? 'A-101' : undefined,
    });
    await this.router.navigateByUrl('/home');
  }
}
