import { Component, computed, input } from '@angular/core';

export interface BarItem {
  label: string;
  value: number;
}

/**
 * Ranked horizontal bars in one hue, largest first: name, bar, value at the
 * tip. Bars share one baseline so they compare exactly.
 */
@Component({
  selector: 'app-bar-list',
  template: `
    <ul class="list" [attr.aria-label]="ariaLabel()">
      @for (b of items(); track b.label) {
        <li class="row" tabindex="0" [attr.aria-label]="b.label + ': ' + b.value + (share(b) !== null ? ' (' + share(b) + '%)' : '')">
          <span class="name">{{ b.label }}</span>
          <span class="track">
            @if (b.value > 0) {
              <span class="bar" [style.width]="'calc((100% - 52px) * ' + b.value / max() + ')'"></span>
            }
            <span class="value">{{ b.value.toLocaleString('en-IN') }}</span>
          </span>
          @if (share(b) !== null) {
            <span class="tip" role="presentation"><strong>{{ share(b) }}%</strong> {{ shareText() }}</span>
          }
        </li>
      } @empty {
        <li class="empty">{{ emptyText() }}</li>
      }
    </ul>
  `,
  styles: `
    :host { display: block; }
    .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
    .row {
      position: relative;
      display: grid;
      grid-template-columns: minmax(90px, 38%) 1fr;
      align-items: center;
      gap: 10px;
      border-radius: 8px;
      outline: none;
      &:focus-visible { box-shadow: 0 0 0 2px #17365d; }
    }
    .name { font-size: 0.88rem; color: #191919; overflow-wrap: anywhere; }
    .track { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .bar { display: block; height: 14px; min-width: 2px; border-radius: 0 4px 4px 0; background: var(--chart-mark, #257de0); transition: background 0.12s; }
    .value { font-size: 0.85rem; font-weight: 600; color: #191919; font-variant-numeric: tabular-nums; }
    .tip {
      display: none;
      position: absolute;
      right: 0;
      top: -30px;
      background: #fff;
      border: 1px solid rgba(11, 11, 11, 0.1);
      box-shadow: 0 6px 18px rgba(23, 54, 93, 0.14);
      border-radius: 10px;
      padding: 4px 10px;
      font-size: 0.8rem;
      color: #666;
      white-space: nowrap;
      z-index: 2;
      strong { color: #191919; }
    }
    .row:hover, .row:focus-visible {
      .bar { background: #519ced; }
      .tip { display: block; }
    }
    .empty { color: #666; font-size: 0.9rem; }
  `,
})
export class BarListComponent {
  readonly items = input.required<BarItem[]>();
  readonly ariaLabel = input('');
  readonly emptyText = input('');
  /** Words after the share in the tooltip, e.g. "of all complaints". */
  readonly shareText = input('');

  readonly total = computed(() => this.items().reduce((n, b) => n + b.value, 0));
  readonly max = computed(() => Math.max(1, ...this.items().map((b) => b.value)));

  share(b: BarItem): number | null {
    const t = this.total();
    return t > 0 ? Math.round((b.value / t) * 100) : null;
  }
}
