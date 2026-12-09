import { Component, ElementRef, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';

import { compact, niceTicks } from '../dashboard.model';

const HEIGHT = 200;
const M = { top: 22, right: 8, bottom: 24, left: 40 };
const MAX_BAR = 24;
const RADIUS = 4;

interface Col {
  i: number;
  x: number;
  band: number;
  barX: number;
  barW: number;
  y: number;
  h: number;
  path: string;
  label: string;
  value: number;
  muted: boolean;
}

/**
 * Single-series column chart (one hue): thin columns with a rounded top,
 * square at the baseline, hairline gridlines, only the highest value
 * labelled. Every column has a hover / keyboard-focus tooltip; the card's
 * table view holds every value too. Drawn in SVG at the real width.
 */
@Component({
  selector: 'app-column-chart',
  template: `
    <div class="wrap" [style.height.px]="height">
      @if (width() > 0) {
        <svg [attr.width]="width()" [attr.height]="height" role="img" [attr.aria-label]="ariaLabel()">
          @for (t of ticks(); track t) {
            <line class="grid" [attr.x1]="m.left" [attr.x2]="width() - m.right" [attr.y1]="yOf(t)" [attr.y2]="yOf(t)"></line>
            <text class="tick" [attr.x]="m.left - 6" [attr.y]="yOf(t)" dy="0.32em" text-anchor="end">{{ tickText(t) }}</text>
          }
          <line class="base" [attr.x1]="m.left" [attr.x2]="width() - m.right" [attr.y1]="yOf(0)" [attr.y2]="yOf(0)"></line>
          @for (c of cols(); track c.i) {
            @if (c.h > 0) {
              <path class="bar" [class.active]="active() === c.i" [attr.d]="c.path"></path>
            }
            <text class="xlabel" [class.muted]="c.muted" [attr.x]="c.x + c.band / 2" [attr.y]="height - 6" text-anchor="middle">{{ c.label }}</text>
          }
          @if (peak(); as p) {
            <text class="peak" [attr.x]="p.x + p.band / 2" [attr.y]="p.y - 6" text-anchor="middle">{{ format()(p.value) }}</text>
          }
          @for (c of cols(); track c.i) {
            <rect
              class="hit"
              [attr.x]="c.x"
              [attr.y]="m.top"
              [attr.width]="c.band"
              [attr.height]="height - m.top"
              tabindex="0"
              role="graphics-symbol"
              [attr.aria-label]="fullLabels()[c.i] + ': ' + describe(c)"
              (pointerenter)="active.set(c.i)"
              (pointerleave)="active.set(null)"
              (focus)="active.set(c.i)"
              (blur)="active.set(null)"
            ></rect>
          }
        </svg>
        @if (activeCol(); as c) {
          <div class="tip" role="presentation" [style.left.px]="tipLeft(c)" [style.top.px]="Math.max(0, c.y - 58)">
            <strong>{{ describe(c) }}</strong>
            <span>{{ fullLabels()[c.i] }}</span>
          </div>
        }
      }
    </div>
  `,
  styles: `
    :host { display: block; }
    .wrap { position: relative; width: 100%; }
    svg { display: block; overflow: visible; }
    .grid { stroke: #e7e7e7; stroke-width: 1; shape-rendering: crispEdges; }
    .base { stroke: #c2c2c2; stroke-width: 1; shape-rendering: crispEdges; }
    .tick, .xlabel { fill: #666666; font-size: 11px; font-variant-numeric: tabular-nums; }
    .xlabel.muted { fill: #a0a0a0; }
    .peak { fill: #191919; font-size: 12px; font-weight: 600; }
    .bar { fill: var(--chart-mark, #257de0); transition: fill 0.12s; }
    .bar.active { fill: #519ced; }
    .hit { fill: transparent; cursor: default; outline: none; }
    .hit:focus-visible { stroke: #17365d; stroke-width: 2; }
    .tip {
      position: absolute;
      pointer-events: none;
      background: #ffffff;
      border: 1px solid rgba(11, 11, 11, 0.1);
      box-shadow: 0 6px 18px rgba(23, 54, 93, 0.14);
      border-radius: 10px;
      padding: 6px 10px;
      white-space: nowrap;
      display: flex;
      flex-direction: column;
      font-size: 0.8rem;
      color: #666666;
      z-index: 2;
      strong { color: #191919; font-size: 0.95rem; }
    }
  `,
})
export class ColumnChartComponent implements OnInit, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private observer?: ResizeObserver;

  readonly labels = input.required<string[]>();
  /** Full names for tooltips and screen readers (defaults to labels). */
  readonly longLabels = input<string[] | null>(null);
  readonly values = input.required<number[]>();
  /** Columns shown as not applicable (for example months not due yet). */
  readonly muted = input<boolean[]>([]);
  readonly mutedText = input('');
  /** Fixed top of the scale (for example the number of flats). */
  readonly max = input<number | null>(null);
  readonly format = input<(v: number) => string>((v) => v.toLocaleString('en-IN'));
  /** Tooltip / accessible text of a value; defaults to format. */
  readonly describeValue = input<((v: number) => string) | null>(null);
  readonly ariaLabel = input('');

  readonly height = HEIGHT;
  readonly m = M;
  readonly Math = Math;
  readonly width = signal(0);
  readonly active = signal<number | null>(null);

  readonly fullLabels = computed(() => this.longLabels() ?? this.labels());
  readonly ticks = computed(() => niceTicks(Math.max(this.max() ?? 0, ...this.values(), 0)));
  private readonly top = computed(() => this.ticks()[this.ticks().length - 1] || 1);

  readonly cols = computed<Col[]>(() => {
    const w = this.width();
    const values = this.values();
    const n = Math.max(1, values.length);
    const band = (w - M.left - M.right) / n;
    const barW = Math.max(4, Math.min(MAX_BAR, band * 0.62));
    return values.map((value, i) => {
      const x = M.left + i * band;
      const y = this.yOf(value);
      const h = this.yOf(0) - y;
      const barX = x + (band - barW) / 2;
      return { i, x, band, barX, barW, y, h, path: columnPath(barX, y, barW, h), label: this.labels()[i] ?? '', value, muted: !!this.muted()[i] };
    });
  });

  /** Only the highest column gets a value label. */
  readonly peak = computed(() => {
    const cols = this.cols().filter((c) => !c.muted && c.value > 0);
    return cols.length ? cols.reduce((a, b) => (b.value > a.value ? b : a)) : null;
  });

  readonly activeCol = computed(() => {
    const i = this.active();
    return i === null ? null : (this.cols()[i] ?? null);
  });

  ngOnInit(): void {
    const el = this.host.nativeElement;
    this.width.set(Math.floor(el.getBoundingClientRect().width));
    this.observer = new ResizeObserver((entries) => {
      const w = Math.floor(entries[0].contentRect.width);
      if (w !== this.width()) this.width.set(w);
    });
    this.observer.observe(el);
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }

  yOf(v: number): number {
    const plot = HEIGHT - M.top - M.bottom;
    return M.top + plot - (v / this.top()) * plot;
  }

  tickText(v: number): string {
    return compact(v);
  }

  describe(c: Col): string {
    if (c.muted && this.mutedText()) return this.mutedText();
    return (this.describeValue() ?? this.format())(c.value);
  }

  tipLeft(c: Col): number {
    const center = c.x + c.band / 2;
    return Math.min(Math.max(0, center - 70), Math.max(0, this.width() - 150));
  }
}

/** Column with a 4px rounded top and a square base. */
export function columnPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0) return '';
  const r = Math.min(RADIUS, h, w / 2);
  const b = y + h;
  return `M${x},${b}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${b}Z`;
}
