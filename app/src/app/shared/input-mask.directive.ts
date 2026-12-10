import { Directive, inject, input } from '@angular/core';
import { NgControl } from '@angular/forms';

import { MaskKind, applyMask } from '../core/society/formats';

/**
 * Formats an ion-input while it is typed: <ion-input abMask="mobile"> shows
 * "98765 43210", abMask="vehicle" shows "GJ 01 AB 1234". The cursor stays
 * after the same letter or digit. Validation and the server still check the
 * value; the spaces are removed before it is sent.
 */
@Directive({
  selector: 'ion-input[abMask]',
  host: { '(ionInput)': 'onInput($event)' },
})
export class InputMaskDirective {
  readonly abMask = input.required<MaskKind>();
  private readonly control = inject(NgControl, { optional: true, self: true });

  onInput(event: Event): void {
    const ion = event.target as HTMLIonInputElement;
    const native = (event as CustomEvent<{ event?: Event }>).detail?.event?.target as HTMLInputElement | undefined;
    const raw = String(ion.value ?? '');
    const next = applyMask(this.abMask(), raw);
    if (next === raw) return;
    // Letters and digits before the cursor, so it can be put back in the same place.
    const caret = native?.selectionStart ?? raw.length;
    const keep = raw.slice(0, caret).replace(/[^A-Za-z0-9]/g, '').length;
    ion.value = next;
    if (native) native.value = next;
    this.control?.control?.setValue(next);
    if (native && document.activeElement === native) {
      let pos = 0;
      for (let seen = 0; pos < next.length && seen < keep; pos++) {
        if (/[A-Za-z0-9]/.test(next[pos])) seen++;
      }
      try {
        native.setSelectionRange(pos, pos);
      } catch {
        // Some input types (tel on old browsers) do not support it; the cursor goes to the end.
      }
    }
  }
}
