import { Pipe, PipeTransform } from '@angular/core';

import { formatRupees } from '../features/receipt/receipt';

/** Usage: {{ 3000 | rupees }} -> ₹3,000 */
@Pipe({ name: 'rupees' })
export class RupeesPipe implements PipeTransform {
  transform(amount: number | null | undefined): string {
    return amount === null || amount === undefined ? '' : formatRupees(amount);
  }
}
