import { Injectable, inject } from '@angular/core';

import { ApiService } from '../../core/api/api.service';
import {
  ApplicationDetail,
  ApplicationSummary,
  DecideRequest,
  IssueAction,
  ListFilters,
  ListResult,
  PreparedFile,
} from './application.model';

export interface SubmitProgress {
  /** Files uploaded so far, and in total. */
  done: number;
  total: number;
}

/** Applications API. The server checks every permission again. */
@Injectable({ providedIn: 'root' })
export class ApplicationsService {
  private readonly api = inject(ApiService);

  /**
   * Uploads each document (staged to this user on the server), then submits
   * the form with the file ids. Returns the new application number.
   */
  async submit(
    type: string,
    fields: Record<string, string>,
    files: Record<string, PreparedFile[]>,
    onProgress?: (p: SubmitProgress) => void,
    payment?: { mode: string; reference: string; paidOn: string; proof: PreparedFile | null } | null,
  ): Promise<ApplicationDetail & { appNo: string }> {
    const total = Object.values(files).reduce((n, list) => n + list.length, 0);
    let done = 0;
    onProgress?.({ done, total });
    const ids: Record<string, string[]> = {};
    for (const [fieldKey, list] of Object.entries(files)) {
      if (list.length === 0) {
        continue;
      }
      ids[fieldKey] = [];
      for (const file of list) {
        const res = await this.api.call<{ fileId: string }>('uploadFile', {
          type,
          fieldKey,
          mimeType: file.mimeType,
          fileName: file.name.slice(0, 120),
          dataBase64: file.dataBase64,
        });
        ids[fieldKey].push(res.fileId);
        done++;
        onProgress?.({ done, total });
      }
    }
    let pay: Record<string, string> | undefined;
    if (payment) {
      pay = { mode: payment.mode, paidOn: payment.paidOn };
      if (payment.reference) pay['reference'] = payment.reference;
      if (payment.proof) {
        const up = await this.api.call<{ fileId: string }>('uploadDuesProof', {
          mimeType: payment.proof.mimeType,
          fileName: payment.proof.name.slice(0, 120),
          dataBase64: payment.proof.dataBase64,
        });
        pay['proofFileId'] = up.fileId;
      }
    }
    const res = await this.api.call<{ appNo: string; application: ApplicationDetail }>('submitApplication', {
      type,
      fields,
      files: ids,
      ...(pay ? { payment: pay } : {}),
    });
    return { ...res.application, appNo: res.appNo };
  }

  async mine(): Promise<ApplicationSummary[]> {
    return (await this.api.call<{ applications: ApplicationSummary[] }>('myApplications')).applications;
  }

  /** The list last loaded in this sign-in (shown at once while it refreshes), or null. */
  peekMine(): ApplicationSummary[] | null {
    return this.api.peek<{ applications: ApplicationSummary[] }>('myApplications')?.applications ?? null;
  }

  get(appNo: string): Promise<ApplicationDetail> {
    return this.api.call<ApplicationDetail>('getApplication', { appNo });
  }

  peekGet(appNo: string): ApplicationDetail | null {
    return this.api.peek<ApplicationDetail>('getApplication', { appNo }) ?? null;
  }

  list(filters: ListFilters): Promise<ListResult> {
    return this.api.call<ListResult>('listApplications', cleanFilters(filters));
  }

  peekList(filters: ListFilters): ListResult | null {
    return this.api.peek<ListResult>('listApplications', cleanFilters(filters)) ?? null;
  }

  /** Committee: add a step, resolve, reject or re-open a complaint. */
  issueUpdate(appNo: string, action: IssueAction, note: string): Promise<ApplicationDetail> {
    return this.api.call<ApplicationDetail>('issueUpdate', { appNo, action, note });
  }

  /** Resident: is the resolved complaint really solved? */
  issueFeedback(appNo: string, resolved: boolean, rating: number | null, comment: string): Promise<ApplicationDetail> {
    const data: Record<string, unknown> = { appNo, resolved };
    if (rating) data['rating'] = rating;
    if (comment) data['comment'] = comment;
    return this.api.call<ApplicationDetail>('issueFeedback', data);
  }

  decide(request: DecideRequest): Promise<ApplicationDetail> {
    return this.api.call<ApplicationDetail>('decide', request);
  }

  /** Gets a one-time token and downloads the decrypted document as a Blob. */
  async openFile(fileId: string): Promise<{ blob: Blob; name: string; mimeType: string }> {
    const { token } = await this.api.call<{ token: string }>('getFileToken', { fileId });
    const file = await this.api.call<{ mimeType: string; name: string; dataBase64: string }>('downloadFile', { token });
    return { blob: base64ToBlob(file.dataBase64, file.mimeType), name: file.name, mimeType: file.mimeType };
  }
}

export function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

/** Filters as sent to the server: empty ones left out, text trimmed. */
function cleanFilters(filters: ListFilters): Record<string, string | number> {
  const clean: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(filters)) {
    if (v !== undefined && v !== null && v !== '') {
      clean[k] = typeof v === 'string' ? v.trim() : v;
    }
  }
  return clean;
}
