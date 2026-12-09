import { Component, computed, input } from '@angular/core';
import { IonChip, IonLabel } from '@ionic/angular/standalone';

import { TranslatePipe } from '../../../core/i18n/translate.pipe';
import { statusColor } from '../application.model';

/** A coloured status chip. The status text is translated (status.<value>). */
@Component({
  selector: 'app-status-chip',
  imports: [IonChip, IonLabel, TranslatePipe],
  template: `
    <span class="wrap" [class]="'wrap tone-' + color()" [class.outline]="outline()">
    <ion-chip class="chip">
      <ion-label>
        @if (prefix()) {
          <span class="prefix">{{ prefix()! | t }}:</span>
        }
        {{ 'status.' + status() | t }}
      </ion-label>
    </ion-chip>
    </span>
  `,
  styles: `
    .chip { margin: 2px 6px 2px 0; font-weight: 600; min-height: 30px; --background: #eef1f5; --color: #3b4450; border-radius: 999px; }
    .wrap { display: inline-block; }
    .outline .chip { --background: #fff; border: 1px solid #d5dce4; }
    .tone-success .chip { --color: #1a6c2e; } .tone-success:not(.outline) .chip { --background: #e3f4e7; }
    .tone-danger .chip { --color: #9e211a; } .tone-danger:not(.outline) .chip { --background: #fbe5e3; }
    .tone-warning .chip { --color: #794f00; } .tone-warning:not(.outline) .chip { --background: #fdf1d8; }
    .tone-secondary .chip { --color: #1f5a92; } .tone-secondary:not(.outline) .chip { --background: #e2eefa; }
    .prefix { font-weight: 400; margin-right: 4px; }
  `,
})
export class StatusChipComponent {
  readonly status = input.required<string>();
  readonly prefix = input<string | null>(null);
  readonly outline = input(false);
  readonly color = computed(() => statusColor(this.status()));
}
