import { Injectable, inject } from '@angular/core';

import { ApiService } from '../../core/api/api.service';

/** What the server says about a scanned letter, permit or maintenance receipt. */
export interface DocCheck {
  result: 'valid' | 'notApproved' | 'pending' | 'rejected' | 'void' | 'invalid' | 'notFound' | 'notYet' | 'expired' | 'cancelled';
  kind: 'application' | 'dues' | 'permit';
  ref?: string;
  /** Permit answers carry appNo instead of ref. */
  appNo?: string;
  flatNo?: string;
  // Application / letter
  type?: string;
  name?: string;
  status?: string;
  submittedOn?: string;
  approvedAt?: string;
  decidedByRole?: string;
  paymentStatus?: string;
  amount?: number | null;
  permitStatus?: string;
  // Maintenance receipt
  fy?: string;
  plan?: string;
  months?: string[];
  lateFee?: number;
  mode?: string;
  receivedOn?: string;
  reviewedByRole?: string;
  // Lift permit
  direction?: string;
  date?: string;
  timeSlot?: string;
  items?: string;
}

/** Chairman / secretary: checks a document on the server (the only source of truth). */
@Injectable({ providedIn: 'root' })
export class VerifyService {
  private readonly api = inject(ApiService);

  verify(code: string): Promise<DocCheck> {
    return this.api.call<DocCheck>('verifyDocument', { code });
  }
}

/** "AB-00012", "12" -> "AB-00012", "md-34" -> "MD-00034"; other text as typed. */
export function typedRef(value: string): string {
  const v = value.trim().toUpperCase().replace(/\s+/g, '');
  if (/^\d{1,5}$/.test(v)) return 'AB-' + v.padStart(5, '0');
  const m = /^(AB|MD)-?(\d{1,5})$/.exec(v);
  return m ? `${m[1]}-${m[2].padStart(5, '0')}` : value.trim();
}
