import { Injectable, inject } from '@angular/core';

import { ApiService } from '../../core/api/api.service';
import { DuesOverview, DuesPayment, FlatYear, RecordDuesRequest } from './dues.model';

/** Society maintenance dues API. The server checks every permission again. */
@Injectable({ providedIn: 'root' })
export class DuesService {
  private readonly api = inject(ApiService);

  overview(fy?: string): Promise<DuesOverview> {
    return this.api.call<DuesOverview>('duesOverview', fy ? { fy } : {});
  }

  /** A flat's year. Residents always get their own flat. */
  flat(fy?: string, flatNo?: string): Promise<FlatYear> {
    const data: Record<string, string> = {};
    if (fy) data['fy'] = fy;
    if (flatNo) data['flatNo'] = flatNo;
    return this.api.call<FlatYear>('duesFlat', data);
  }

  payment(paymentId: string): Promise<DuesPayment> {
    return this.api.call<DuesPayment>('duesPayment', { paymentId });
  }

  record(request: RecordDuesRequest): Promise<DuesPayment> {
    const data: Record<string, unknown> = { ...request };
    for (const k of Object.keys(data)) if (data[k] === '' || data[k] === undefined) delete data[k];
    return this.api.call<DuesPayment>('recordDues', data);
  }

  void(paymentId: string, reason: string): Promise<DuesPayment> {
    return this.api.call<DuesPayment>('voidDues', { paymentId, reason });
  }
}
