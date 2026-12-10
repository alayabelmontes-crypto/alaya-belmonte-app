import { Injectable, inject } from '@angular/core';

import { ApiService } from '../../core/api/api.service';
import { AuditFilters, AuditPage, IntegrityResult, SettingsResponse, SettingsValues, SystemStatus, cleanFilters } from './admin.model';

@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly api = inject(ApiService);

  settings(): Promise<SettingsResponse> {
    return this.api.call<SettingsResponse>('adminGetSettings', {});
  }

  saveSettings(settings: Partial<SettingsValues>): Promise<SettingsResponse> {
    return this.api.call<SettingsResponse>('adminUpdateSettings', { settings });
  }

  auditLog(filters: AuditFilters, page: number): Promise<AuditPage> {
    return this.api.call<AuditPage>('adminAuditLog', { ...cleanFilters(filters), page });
  }

  status(): Promise<SystemStatus> {
    return this.api.call<SystemStatus>('adminSystemStatus', {});
  }

  integrityScan(): Promise<IntegrityResult> {
    return this.api.call<IntegrityResult>('adminIntegrityScan', {});
  }

  /** Fix a payment that failed the check: back to the committee for approval, or cancel it. */
  repairDues(paymentId: string, action: 'review' | 'void'): Promise<unknown> {
    return this.api.call('adminRepairDues', { paymentId, action });
  }
}
