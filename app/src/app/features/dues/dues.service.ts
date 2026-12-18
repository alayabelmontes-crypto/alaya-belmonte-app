import { Injectable, inject } from '@angular/core';

import { ApiService } from '../../core/api/api.service';
import { SessionStore } from '../../core/session/session.store';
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

/** The committee's Home figures (one server call instead of five). */
export interface HomeSummary {
  pendingApplications: number;
  openIssues: number;
  allApplications: number;
  duesPendingFlats: number;
  duesToConfirm: number;
}

/** Society maintenance dues API. The server checks every permission again. */
@Injectable({ providedIn: 'root' })
export class DuesService {
  private readonly api = inject(ApiService);
  /** Last answer per flat and year, shown at once while the fresh one loads (memory only). */
  private readonly flatCache = new Map<string, FlatYear>();
  private readonly session = inject(SessionStore);

  overview(fy?: string): Promise<DuesOverview> {
    return this.api.call<DuesOverview>('duesOverview', fy ? { fy } : {});
  }

  /** The overview last loaded in this sign-in (shown at once while it refreshes), or null. */
  peekOverview(fy?: string): DuesOverview | null {
    return this.api.peek<DuesOverview>('duesOverview', fy ? { fy } : {}) ?? null;
  }

  /** A flat's year. Residents always get their own flat. */
  async flat(fy?: string, flatNo?: string): Promise<FlatYear> {
    const data: Record<string, string> = {};
    if (fy) data['fy'] = fy;
    if (flatNo) data['flatNo'] = flatNo;
    const y = await this.api.call<FlatYear>('duesFlat', data);
    this.flatCache.set(this.cacheKey(fy, flatNo), y);
    if (!fy) this.flatCache.set(this.cacheKey(y.fy, flatNo), y);
    return y;
  }

  /** The last loaded year of a flat on this screen session, or null (never stale across users). */
  peekFlat(fy?: string, flatNo?: string): FlatYear | null {
    return this.flatCache.get(this.cacheKey(fy, flatNo)) ?? null;
  }

  private cacheKey(fy?: string, flatNo?: string): string {
    return `${this.session.user()?.id ?? ''}|${this.session.role() ?? ''}|${fy ?? ''}|${flatNo ?? ''}`;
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

  /** Chairman / secretary / admin: the Home figures in one call. */
  homeSummary(): Promise<HomeSummary> {
    return this.api.call<HomeSummary>('homeSummary');
  }

  peekHomeSummary(): HomeSummary | null {
    return this.api.peek<HomeSummary>('homeSummary') ?? null;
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

  peekInbox(): DuesInbox | null {
    return this.api.peek<DuesInbox>('duesInbox') ?? null;
  }

  /** Chairman / secretary: approve a reported payment, or reject it with a reason. */
  review(paymentId: string, decision: 'Approve' | 'Reject', reason?: string, fileId?: string): Promise<DuesPayment> {
    const data: Record<string, string> = { paymentId, decision };
    if (reason) data['reason'] = reason;
    if (fileId) data['fileId'] = fileId;
    return this.api.call<DuesPayment>('reviewDues', data);
  }

  /** Chairman / secretary / admin: stage the office's optional file (photo or PDF) for a payment. */
  uploadOfficeFile(file: { mimeType: string; fileName: string; dataBase64: string }): Promise<{ fileId: string }> {
    return this.api.call<{ fileId: string }>('uploadDuesOfficeFile', file);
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
