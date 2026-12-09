import { Component, input } from '@angular/core';

export interface MeterItem {
  label: string;
  /** 0-100, or null when nothing applies yet. */
  percent: number | null;
  note: string;
}

/** One ratio per row: name, a meter on a lighter track of the same hue, the figure. */
@Component({
  selector: 'app-meter-list',
  template: `
    <ul class="list">
      @for (m of items(); track m.label) {
        <li class="row">
          <span class="name">{{ m.label }}</span>
          <span
            class="meter"
            role="meter"
            aria-valuemin="0"
            aria-valuemax="100"
            [attr.aria-valuenow]="m.percent ?? 0"
            [attr.aria-label]="m.label"
          >
            @if (m.percent) {
              <span class="fill" [style.width.%]="m.percent"></span>
            }
          </span>
          <span class="figure">{{ m.percent === null ? '–' : m.percent + '%' }}</span>
          <span class="note">{{ m.note }}</span>
        </li>
      }
    </ul>
  `,
  styles: `
    :host { display: block; }
    .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 14px; }
    .row { display: grid; grid-template-columns: 80px 1fr auto; grid-template-rows: auto auto; align-items: center; column-gap: 12px; row-gap: 2px; }
    .name { font-size: 0.9rem; color: #191919; font-weight: 600; }
    .meter { display: block; height: 10px; border-radius: 999px; background: #cce3fd; overflow: hidden; }
    .fill { display: block; height: 100%; border-radius: 999px; background: var(--chart-mark, #257de0); }
    .figure { font-size: 0.95rem; font-weight: 700; color: #191919; min-width: 3ch; text-align: right; }
    .note { grid-column: 2 / 4; font-size: 0.78rem; color: #666; }
  `,
})
export class MeterListComponent {
  readonly items = input.required<MeterItem[]>();
}
