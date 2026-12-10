import { Injectable, inject } from '@angular/core';

import { ApiService } from '../../core/api/api.service';
import {
  DuesInbox,
  DuesOverview,
  DuesPayment,
  DuesSettings,
  DuesSettingsValues,
  FlatYear,
  Occupancy,
  RecordDuesRequest,
  SubmitDuesRequest,
} from './dues.model';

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

  /** Maintenance rates, last dates and late fees (chairman, secretary; the admin sees them). */
  settings(): Promise<DuesSettings> {
    return this.api.call<DuesSettings>('duesSettings');
  }

  /** Chairman / secretary: change maintenance settings (only the changed keys). */
  updateSettings(settings: Partial<DuesSettingsValues>): Promise<DuesSettings> {
    return this.api.call<DuesSettings>('updateDuesSettings', { settings });
  }

  /** Chairman / secretary / admin: payments residents reported, to confirm. */
  inbox(): Promise<DuesInbox> {
    return this.api.call<DuesInbox>('duesInbox');
  }

  /** Chairman / secretary: approve a reported payment, or reject it with a reason. */
  review(paymentId: string, decision: 'Approve' | 'Reject', reason?: string): Promise<DuesPayment> {
    return this.api.call<DuesPayment>('reviewDues', reason ? { paymentId, decision, reason } : { paymentId, decision });
  }

  /** Resident: owner or tenant (sets the rate; taken as given). */
  setOccupancy(occupancy: Occupancy): Promise<{ occupancy: Occupancy }> {
    return this.api.call('setOccupancy', { occupancy });
  }

  /** Resident: stage a payment screenshot (base64, already compressed). */
  uploadProof(file: { mimeType: string; fileName: string; dataBase64: string }): Promise<{ fileId: string }> {
    return this.api.call<{ fileId: string }>('uploadDuesProof', file);
  }

  /** Resident: report a payment made online; it waits for the chairman or secretary. */
  submit(request: SubmitDuesRequest): Promise<DuesPayment> {
    const data: Record<string, unknown> = { ...request };
    for (const k of Object.keys(data)) if (data[k] === '' || data[k] === undefined) delete data[k];
    return this.api.call<DuesPayment>('submitDues', data);
  }
}
