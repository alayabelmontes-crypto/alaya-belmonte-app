import { Component, input, signal } from '@angular/core';

import { TranslatePipe } from '../../../core/i18n/translate.pipe';

export interface TableView {
  head: string[];
  rows: string[][];
}

/**
 * A chart in a card: title, subtitle, the chart (projected) and a
 * Chart / Table switch, so every value can be read without hovering.
 */
@Component({
  selector: 'app-chart-card',
  imports: [TranslatePipe],
  template: `
    <section class="card surface" [attr.aria-labelledby]="id">
      <header>
        <div>
          <h3 [id]="id">{{ heading() }}</h3>
          @if (subtitle()) {
            <p class="sub">{{ subtitle() }}</p>
          }
        </div>
        @if (table()) {
          <button type="button" class="switch" (click)="showTable.set(!showTable())" [attr.aria-pressed]="showTable()" data-test="table-toggle">
            {{ (showTable() ? 'dash.showChart' : 'dash.showTable') | t }}
          </button>
        }
      </header>
      @if (showTable() && table(); as t) {
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                @for (h of t.head; track $index) {
                  <th scope="col">{{ h }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (r of t.rows; track $index) {
                <tr>
                  @for (c of r; track $index) {
                    @if ($first) {
                      <th scope="row">{{ c }}</th>
                    } @else {
                      <td>{{ c }}</td>
                    }
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <ng-content></ng-content>
      }
    </section>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .card { padding: 16px; height: 100%; box-sizing: border-box; }
    header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; }
    h3 { margin: 0; font-size: 1rem; color: #191919; }
    .sub { margin: 2px 0 0; font-size: 0.8rem; color: #666; }
    .switch {
      flex: none;
      border: 1px solid rgba(11, 11, 11, 0.14);
      background: #fff;
      color: #17365d;
      font: inherit;
      font-size: 0.8rem;
      font-weight: 600;
      padding: 5px 12px;
      border-radius: 999px;
      cursor: pointer;
      &:focus-visible { outline: 2px solid #17365d; outline-offset: 2px; }
    }
    .table-wrap { overflow-x: auto; max-height: 260px; }
    table { width: 100%; border-collapse: collapse; font-size: 0.85rem; font-variant-numeric: tabular-nums; }
    th, td { padding: 6px 8px; border-bottom: 1px solid #e7e7e7; text-align: right; }
    th:first-child, thead th:first-child { text-align: left; }
    thead th { color: #666; font-weight: 600; position: sticky; top: 0; background: #fff; }
    tbody th { font-weight: 500; color: #191919; }
  `,
})
export class ChartCardComponent {
  private static next = 0;
  readonly id = 'chart-' + ++ChartCardComponent.next;
  readonly heading = input.required<string>();
  readonly subtitle = input('');
  readonly table = input<TableView | null>(null);
  readonly showTable = signal(false);
}
