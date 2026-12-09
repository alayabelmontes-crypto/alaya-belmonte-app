import { Injectable, inject } from '@angular/core';

import { ApiService } from '../../core/api/api.service';
import { Dashboard } from './dashboard.model';

@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly api = inject(ApiService);

  /** `fresh` skips the server's few-minute cache. */
  load(fy?: string, fresh = false): Promise<Dashboard> {
    const data: Record<string, unknown> = {};
    if (fy) data['fy'] = fy;
    if (fresh) data['fresh'] = true;
    return this.api.call<Dashboard>('dashboard', data);
  }
}
