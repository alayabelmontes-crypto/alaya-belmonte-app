import { Injectable, inject } from '@angular/core';

import { ApiService } from '../../core/api/api.service';
import { PermitCheck } from '../applications/application.model';

/** Security: checks a lift permit on the server (the only source of truth). */
@Injectable({ providedIn: 'root' })
export class PermitService {
  private readonly api = inject(ApiService);

  verify(code: string): Promise<PermitCheck> {
    return this.api.call<PermitCheck>('verifyPermit', { code });
  }
}
