import { Component, computed, input } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';

import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { DuesStatus } from './dues.model';

type StepState = 'done' | 'now' | 'bad' | 'todo';

const PILL_ICON: Record<DuesStatus, string> = {
  Pending: 'hourglass-outline',
  Active: 'checkmark-circle-outline',
  Rejected: 'close-circle-outline',
  Void: 'close-circle-outline',
};

/** Coloured status pill with an icon: Waiting for approval / Paid / Not accepted / Cancelled. */
@Component({
  selector: 'app-pay-status-pill',
  imports: [IonIcon, TranslatePipe],
  template: `
    <span class="pill" [class]="'pill s-' + status()" data-test="pay-status">
      <ion-icon [name]="icon()" aria-hidden="true"></ion-icon>
      {{ 'payStatus.' + status() | t }}
    </span>
  `,
  styles: `
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 10px 4px 8px;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 700;
      line-height: 1.2;
      white-space: nowrap;
      ion-icon { font-size: 1rem; }
    }
    .s-Pending { background: #fff3d6; color: #7a5200; }
    .s-Active { background: #dff5e8; color: #17663a; }
    .s-Rejected { background: #fde4e4; color: #a32121; }
    .s-Void { background: #eceff3; color: #5b6472; }
  `,
})
export class PayStatusPillComponent {
  readonly status = input.required<DuesStatus>();
  readonly icon = computed(() => PILL_ICON[this.status()]);
}

/**
 * Three steps of a payment the resident reported:
 * Submitted → Checked by the chairman / secretary → Receipt ready.
 */
@Component({
  selector: 'app-pay-progress',
  imports: [IonIcon, TranslatePipe],
  template: `
    <ol class="steps" [attr.aria-label]="'payStatus.progress' | t" data-test="pay-progress">
      @for (s of steps(); track s.key; let last = $last) {
        <li [class]="s.state">
          <span class="dot" aria-hidden="true">
            @switch (s.state) {
              @case ('done') { <ion-icon name="checkmark-outline"></ion-icon> }
              @case ('bad') { <ion-icon name="close-outline"></ion-icon> }
              @case ('now') { <span class="pulse"></span> }
            }
          </span>
          <span class="label">{{ s.key | t }}</span>
          @if (!last) { <span class="bar" aria-hidden="true"></span> }
        </li>
      }
    </ol>
  `,
  styles: `
    .steps {
      list-style: none;
      margin: 10px 0 2px;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
    }
    li { position: relative; display: flex; flex-direction: column; align-items: center; text-align: center; gap: 6px; }
    .dot {
      position: relative;
      z-index: 1;
      display: grid;
      place-items: center;
      width: 26px;
      height: 26px;
      border-radius: 50%;
      background: #eceff3;
      border: 2px solid #d5dbe3;
      color: #fff;
      font-size: 15px;
    }
    .bar {
      position: absolute;
      top: 12px;
      left: calc(50% + 15px);
      width: calc(100% - 30px);
      height: 3px;
      border-radius: 3px;
      background: #d5dbe3;
    }
    .label { font-size: 0.74rem; line-height: 1.25; color: var(--ion-color-medium-shade); max-width: 11ch; }
    .done .dot { background: #1f8a4c; border-color: #1f8a4c; }
    .done .bar { background: #1f8a4c; }
    .done .label { color: #17663a; font-weight: 600; }
    .now .dot { background: #fff; border-color: #c98a00; }
    .now .label { color: #7a5200; font-weight: 700; }
    .bad .dot { background: #c62828; border-color: #c62828; }
    .bad .label { color: #a32121; font-weight: 700; }
    .pulse {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #c98a00;
      animation: pulse 1.4s ease-in-out infinite;
    }
    @keyframes pulse { 0%, 100% { transform: scale(0.7); opacity: 0.6; } 50% { transform: scale(1.1); opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .pulse { animation: none; } }
  `,
})
export class PayProgressComponent {
  readonly status = input.required<DuesStatus>();

  readonly steps = computed<{ key: string; state: StepState }[]>(() => {
    const s = this.status();
    const check: StepState = s === 'Pending' ? 'now' : s === 'Active' ? 'done' : 'bad';
    const receipt: StepState = s === 'Active' ? 'done' : 'todo';
    return [
      { key: 'payStatus.step.sent', state: 'done' },
      { key: s === 'Rejected' || s === 'Void' ? 'payStatus.step.notAccepted' : 'payStatus.step.check', state: check },
      { key: 'payStatus.step.receipt', state: receipt },
    ];
  });
}
