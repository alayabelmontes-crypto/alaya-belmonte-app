import { Injectable, inject } from '@angular/core';
import { strToU8, zipSync, Zippable } from 'fflate';

import { ApiRequestError, ApiService } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { ListFilters } from '../applications/application.model';
import { DuesPayment } from '../dues/dues.model';
import { saveFile, Sheet, writeXlsx, xlsxFiles, XLSX_MIME } from '../../shared/xlsx';
import { applicationsSheets, DuesExport, duesSheets, ExportApp, istStamp, Page, safeName, todayStamp } from './export.model';

export interface Progress {
  /** i18n key of the current step. */
  step: string;
  done: number;
  total: number;
}

export interface BackupSummary {
  generatedAt: string;
  society: string;
  pageSize: number;
  counts: { users: number; applications: number; dues: number; audit: number; files: number };
  fileBytes: number;
  settings: Record<string, unknown>;
}

export interface BackupResult {
  fileName: string;
  bytes: number;
  documents: number;
  documentErrors: number;
}

interface BackupUser {
  email: string;
  name: string;
  mobile: string;
  flatNo: string;
  requestedFlatNo: string;
  role: string;
  status: string;
  createdAt: string;
  tampered?: boolean;
}

interface BackupAudit {
  ts: string;
  actor: string;
  role: string;
  action: string;
  appNo: string;
  result: string;
  details: unknown;
}

interface BackupFile {
  fileId: string;
  appNo?: string;
  field?: string;
  name?: string;
  mimeType?: string;
  dataBase64?: string;
  error?: string;
}

/** Thrown when the user stops a backup. */
export class ExportCancelled extends Error {
  constructor() {
    super('cancelled');
  }
}

const RETRY_WAIT_MS = 20_000;
const MAX_TRIES = 4;
const FILE_IDS_PER_CALL = 40;

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Excel exports and the admin backup. The server sends the data in pages;
 * the file is built here, in the browser, and never stored anywhere else.
 */
@Injectable({ providedIn: 'root' })
export class ExportService {
  private readonly api = inject(ApiService);
  private readonly i18n = inject(I18nService);
  private readonly t = (key: string, params?: Record<string, string | number>) => this.i18n.t(key, params);

  /** Waits for `ms`, or stops early when cancelled. */
  private wait(ms: number, cancelled?: () => boolean): Promise<void> {
    return new Promise((resolve, reject) => {
      const start = Date.now();
      const tick = () => {
        if (cancelled?.()) reject(new ExportCancelled());
        else if (Date.now() - start >= ms) resolve();
        else setTimeout(tick, 250);
      };
      tick();
    });
  }

  /** API call that waits and tries again when the server asks to slow down or briefly fails. */
  async call<T>(action: string, data: Record<string, unknown>, cancelled?: () => boolean, waitMs = RETRY_WAIT_MS): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      if (cancelled?.()) throw new ExportCancelled();
      try {
        return await this.api.call<T>(action, data);
      } catch (err) {
        const retry = err instanceof ApiRequestError && (err.code === 429 || err.code >= 500 || err.code === 0);
        if (!retry || attempt >= MAX_TRIES) throw err;
        await this.wait(waitMs * attempt, cancelled);
      }
    }
  }

  private async allPages<T>(action: string, data: Record<string, unknown>, step: string, onProgress: (p: Progress) => void, cancelled?: () => boolean): Promise<T[]> {
    const items: T[] = [];
    for (let page = 1; ; page++) {
      const res = await this.call<Page<T>>(action, { ...data, page }, cancelled);
      items.push(...res.items);
      onProgress({ step, done: items.length, total: res.total });
      if (items.length >= res.total || res.items.length === 0) return items;
    }
  }

  /** Applications matching the list filters, as an Excel file. Returns the number exported. */
  async applicationsXlsx(filters: ListFilters, onProgress: (p: Progress) => void = () => undefined): Promise<number> {
    const data: Record<string, unknown> = {};
    for (const k of ['type', 'status', 'flatNo', 'appNo', 'from', 'to'] as const) if (filters[k]) data[k] = filters[k];
    const apps = await this.allPages<ExportApp>('exportApplications', data, 'xl.step.applications', onProgress);
    saveFile(writeXlsx(applicationsSheets(apps, this.t)), `applications-${todayStamp()}.xlsx`, XLSX_MIME);
    return apps.length;
  }

  /** A year's maintenance (flats and payments) as an Excel file. */
  async duesXlsx(fy: string): Promise<number> {
    const d = await this.call<DuesExport>('exportDues', { fy });
    saveFile(writeXlsx(duesSheets(d, this.t)), `maintenance-${d.fy}-${todayStamp()}.xlsx`, XLSX_MIME);
    return d.payments.length;
  }

  /**
   * Full backup (admin): a ZIP with backup.xlsx, the same data as JSON, and
   * optionally every document, decrypted. Stops when `cancelled()` is true.
   */
  async backup(includeDocuments: boolean, onProgress: (p: Progress) => void, cancelled: () => boolean): Promise<BackupResult> {
    onProgress({ step: 'xl.step.summary', done: 0, total: 1 });
    const summary = await this.call<BackupSummary>('adminExport', { part: 'summary' }, cancelled);
    const users = await this.allPages<BackupUser>('adminExport', { part: 'users' }, 'xl.step.users', onProgress, cancelled);
    const apps = await this.allPages<ExportApp>('adminExport', { part: 'applications' }, 'xl.step.applications', onProgress, cancelled);
    const dues = await this.allPages<DuesPayment & { tampered?: boolean }>('adminExport', { part: 'dues' }, 'xl.step.dues', onProgress, cancelled);
    const audit = await this.allPages<BackupAudit>('adminExport', { part: 'audit' }, 'xl.step.audit', onProgress, cancelled);

    const zip: Zippable = {};
    const errors: string[] = [];
    let documents = 0;
    if (includeDocuments) {
      const wanted = apps.flatMap((a) => (a.files ?? []).filter((f) => !f.deleted).map((f) => ({ ...f, appNo: a.appNo })));
      const byId = new Map(wanted.map((f) => [f.fileId, f]));
      let queue = wanted.map((f) => f.fileId);
      let done = 0;
      onProgress({ step: 'xl.step.documents', done, total: wanted.length });
      while (queue.length) {
        const batch = queue.slice(0, FILE_IDS_PER_CALL);
        const res = await this.call<{ files: BackupFile[]; remaining: string[] }>('adminExport', { part: 'files', fileIds: batch.join(',') }, cancelled);
        for (const f of res.files) {
          const meta = byId.get(f.fileId);
          const appNo = safeName(f.appNo ?? meta?.appNo ?? 'unknown', 20);
          if (f.dataBase64) {
            const name = `${safeName(f.field ?? meta?.field ?? 'file', 30)}-${f.fileId.slice(0, 8)}-${safeName(f.name ?? meta?.name ?? 'document')}`;
            zip[`documents/${appNo}/${name}`] = [base64ToBytes(f.dataBase64), { level: 0 }];
            documents++;
          } else {
            errors.push(`${appNo}\t${f.fileId}\t${meta?.name ?? ''}\t${f.error ?? 'failed'}`);
          }
          done++;
        }
        queue = [...res.remaining, ...queue.slice(batch.length)];
        onProgress({ step: 'xl.step.documents', done, total: wanted.length });
      }
    }

    onProgress({ step: 'xl.step.zip', done: 0, total: 1 });
    const t = this.t;
    const sheets: Sheet[] = [
      {
        name: t('xl.users'),
        columns: [
          { header: t('xl.email') }, { header: t('xl.name') }, { header: t('xl.mobile') }, { header: t('receipt.flat') },
          { header: t('xl.requestedFlat') }, { header: t('xl.role') }, { header: t('list.status') }, { header: t('xl.created') },
        ],
        rows: users.map((u) => u.tampered
          ? [t('xl.tampered')]
          : [u.email, u.name, u.mobile, u.flatNo, u.requestedFlatNo, t('role.' + u.role), u.status, istStamp(u.createdAt)]),
      },
      ...applicationsSheets(apps, t),
      {
        name: t('xl.maintenancePayments'),
        columns: [
          { header: t('xl.receiptNo') }, { header: t('dues.year') }, { header: t('receipt.flat') }, { header: t('dues.plan') },
          { header: t('dues.forMonths'), width: 40 }, { header: t('dues.amount'), format: 'money' }, { header: t('receipt.mode') },
          { header: t('receipt.reference') }, { header: t('receipt.receivedOn') }, { header: t('list.status') },
          { header: t('xl.notes'), width: 30 }, { header: t('xl.voidReason'), width: 30 },
        ],
        rows: dues.map((p) => p.tampered
          ? [p.paymentId, '', '', '', t('xl.tampered')]
          : [p.paymentId, p.fy, p.flatNo, t('dues.planName.' + p.plan), p.months.join(', '), p.amount, p.mode, p.reference, p.receivedOn, p.status, p.notes, p.voidReason]),
      },
      {
        name: t('xl.auditLog'),
        columns: [
          { header: t('xl.time') }, { header: t('xl.who') }, { header: t('xl.role') }, { header: t('xl.action') },
          { header: t('xl.appNo') }, { header: t('xl.result') }, { header: t('xl.details'), width: 60 },
        ],
        rows: audit.map((a) => [istStamp(a.ts), a.actor, a.role ? t('role.' + a.role) : '', a.action, a.appNo, a.result, a.details ? JSON.stringify(a.details) : '']),
      },
    ];
    // The workbook goes into the backup as its own ZIP file.
    const wb: Zippable = {};
    for (const [path, xml] of Object.entries(xlsxFiles(sheets))) wb[path] = strToU8(xml);
    zip['backup.xlsx'] = zipSync(wb, { level: 6 });
    const json = (v: unknown) => strToU8(JSON.stringify(v, null, 1));
    zip['data/summary.json'] = json(summary);
    zip['data/users.json'] = json(users);
    zip['data/applications.json'] = json(apps);
    zip['data/maintenance.json'] = json(dues);
    zip['data/audit-log.json'] = json(audit);
    if (errors.length) zip['documents/NOT-INCLUDED.txt'] = strToU8('Application\tDocument id\tName\tReason\n' + errors.join('\n') + '\n');
    zip['README.txt'] = strToU8(
      [
        `${summary.society} - full backup`,
        `Created ${istStamp(summary.generatedAt)} (Indian time) from the society app.`,
        '',
        'THIS FILE HOLDS PERSONAL DATA IN PLAIN FORM (names, phone numbers, emails, documents).',
        'Keep it on an encrypted drive or in a password-protected place. Do not email or share it.',
        'Delete old copies you no longer need.',
        '',
        'backup.xlsx            Users, applications (one sheet per type), maintenance payments, audit log',
        'data/*.json            The same data in full, for a future import',
        includeDocuments ? 'documents/<app no>/    Every document and photo still kept (retention removes old ones)' : 'Documents were not included in this backup.',
        '',
        `Counts: ${users.length} users, ${apps.length} applications, ${dues.length} maintenance payments, ${audit.length} audit entries, ${documents} documents.`,
        'Encryption keys are NOT in this file. Keep the key backup separately (see SECURITY.md).',
        '',
      ].join('\r\n'),
    );
    const bytes = zipSync(zip, { level: 6 });
    const fileName = `alaya-belmonte-backup-${todayStamp()}.zip`;
    saveFile(bytes, fileName, 'application/zip');
    return { fileName, bytes: bytes.length, documents, documentErrors: errors.length };
  }
}
