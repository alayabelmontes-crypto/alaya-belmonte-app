import { Component, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonIcon, IonSpinner } from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { isSafeReturnUrl } from '../../core/guards/return-url';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { SessionStore } from '../../core/session/session.store';

type Mode = 'committee' | 'resident';

/**
 * After sign-in, the chairman and secretary choose how to continue: their
 * committee work, or as a resident of their own flat (pay its maintenance,
 * apply for permits). They can switch any time from Account. Resident mode
 * only lowers what they can do; the server checks it on every call.
 */
@Component({
  selector: 'app-choose-mode',
  imports: [IonContent, IonIcon, IonSpinner, TranslatePipe],
  template: `
    <ion-content>
      <div class="hero">
        <div class="brand">
          <span class="mark" aria-hidden="true">AB</span>
          <span>{{ 'app.name' | t }}</span>
        </div>
      </div>
      <main class="sheet">
        <h1>{{ 'mode.title' | t: { name: firstName() } }}</h1>
        <p class="intro">{{ 'mode.intro' | t }}</p>
        <button type="button" class="choice surface" (click)="choose('committee')" [disabled]="!!busy()" data-test="mode-committee">
          <span class="icon tone-blue"><ion-icon name="briefcase-outline" aria-hidden="true"></ion-icon></span>
          <span class="text">
            <strong>{{ 'mode.committee' | t: { role: ('role.' + realRole() | t) } }}</strong>
            <small>{{ 'mode.committeeHelp' | t }}</small>
          </span>
          @if (busy() === 'committee') {
            <ion-spinner name="crescent"></ion-spinner>
          }
        </button>
        <button
          type="button"
          class="choice surface"
          (click)="choose('resident')"
          [disabled]="!!busy() || !flatNo()"
          data-test="mode-resident"
        >
          <span class="icon tone-green"><ion-icon name="home-outline" aria-hidden="true"></ion-icon></span>
          <span class="text">
            <strong>{{ flatNo() ? ('mode.resident' | t: { flat: flatNo() }) : ('mode.residentNoFlat' | t) }}</strong>
            <small>{{ (flatNo() ? 'mode.residentHelp' : 'mode.noFlatHelp') | t }}</small>
          </span>
          @if (busy() === 'resident') {
            <ion-spinner name="crescent"></ion-spinner>
          }
        </button>
        @if (error(); as message) {
          <p class="error" role="alert">{{ message }}</p>
        }
        <p class="hint">{{ 'mode.switchLater' | t }}</p>
      </main>
    </ion-content>
  `,
  styleUrl: '../pending/pending.page.scss',
  styles: `
    .choice {
      display: flex;
      align-items: center;
      gap: 14px;
      width: 100%;
      padding: 16px;
      margin-bottom: 12px;
      border: 1.5px solid transparent;
      font: inherit;
      color: inherit;
      text-align: left;
      cursor: pointer;
      min-height: 76px;
    }
    .choice:hover:not(:disabled), .choice:focus-visible { border-color: var(--ion-color-primary); outline: none; }
    .choice:disabled { opacity: 0.6; cursor: default; }
    .icon { display: grid; place-items: center; width: 46px; height: 46px; border-radius: 14px; flex: none; font-size: 1.5rem; }
    .tone-blue { background: rgba(37, 125, 224, 0.14); color: #1a5fae; }
    .tone-green { background: rgba(var(--ion-color-success-rgb), 0.16); color: var(--ion-color-success-shade); }
    .text { display: flex; flex-direction: column; gap: 3px; flex: 1; }
    .text small { color: var(--ion-color-medium-shade); font-size: 0.86rem; }
    .hint { text-align: center; color: var(--ion-color-medium-shade); font-size: 0.86rem; }
    .error { color: var(--ion-color-danger); }
  `,
})
export class ChooseModePage {
  private readonly session = inject(SessionStore);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly i18n = inject(I18nService);

  /** Where to go afterwards (query parameter, checked like any return URL). */
  readonly next = input<string>('');
  readonly busy = signal<Mode | null>(null);
  readonly error = signal<string | null>(null);
  readonly flatNo = computed(() => this.session.user()?.flatNo ?? '');
  readonly realRole = computed(() => this.session.realRole() ?? 'chairman');
  readonly firstName = computed(() => (this.session.user()?.name ?? '').split(' ')[0]);

  async choose(mode: Mode): Promise<void> {
    this.busy.set(mode);
    this.error.set(null);
    try {
      if (this.session.user()?.mode !== mode) {
        await this.auth.switchMode(mode);
      }
      const next = this.next();
      const target = mode === 'committee' && isSafeReturnUrl(next) && !next.startsWith('/choose-mode') ? next : '/home';
      await this.router.navigateByUrl(target, { replaceUrl: true });
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    } finally {
      this.busy.set(null);
    }
  }
}
