import { formatVehicle } from '../../core/society/formats';
import { mainStatus, PaymentRecord } from '../applications/application.model';
import { fieldLabel, formType } from '../applications/form-config';
import { DuesOverview, DuesPayment, monthLabel, monthsSummary } from '../dues/dues.model';
import { Translate } from '../receipt/receipt';
import { Cell, Sheet, SheetColumn } from '../../shared/xlsx';

/** One application with every detail, as exportApplications / adminExport return it. */
export interface ExportApp {
  appNo: string;
  type: string;
  createdAt: string;
  updatedAt?: string;
  finalStatus?: string;
  chairmanDecision?: string;
  secretaryDecision?: string;
  paymentStatus?: string;
  issueStatus?: string;
  stickerStatus?: string;
  permitStatus?: string;
  closedAt?: string;
  daysTaken?: string;
  applicant?: { name: string; email: string; mobile: string; flatNo: string };
  fields?: Record<string, string>;
  remarks?: string;
  supervisorRemarks?: string;
  payment?: PaymentRecord | null;
  approvedAt?: string;
  decidedByRole?: string;
  steps?: { ts: string; role: string; action: string; status: string; note: string }[];
  feedbacks?: { round: number; resolved: boolean; rating: number | null; comment: string; at: string }[];
  history?: { ts: string; role: string; action: string; note: string }[];
  /** Old Google Form answers with no field in the app (imported applications). */
  legacy?: Record<string, string> | null;
  files?: { fileId: string; field: string; name: string; mimeType: string; sizeBytes: number; deleted: boolean }[];
  tampered?: boolean;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface DuesExport {
  fy: string;
  year: DuesOverview;
  payments: DuesPayment[];
  tampered: number;
}

/** "2026-12-09 15:30" in Indian time (sorts correctly in Excel). */
export function istStamp(iso: string | undefined, withTime = true): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (isNaN(t)) return iso;
  const s = new Date(t + 330 * 60000).toISOString();
  return withTime ? `${s.slice(0, 10)} ${s.slice(11, 16)}` : s.slice(0, 10);
}

/** "2026-12-09" for a file name. */
export function todayStamp(now = Date.now()): string {
  return new Date(now + 330 * 60000).toISOString().slice(0, 10);
}

function fieldValue(type: string, key: string, raw: string | undefined): string {
  if (!raw) return '';
  const field = formType(type)?.fields.find((f) => f.key === key);
  return field?.type === 'vehicleNo' ? formatVehicle(raw) : raw;
}

function cleanLabel(type: string, key: string): string {
  return fieldLabel(type, key).replace(/\s*\(optional\)$/i, '');
}

function role(t: Translate, r: string | undefined): string {
  return r ? t('role.' + r) : '';
}

function lastRating(a: ExportApp): number | null {
  const rated = (a.feedbacks ?? []).filter((f) => f.resolved && f.rating);
  return rated.length ? rated[rated.length - 1].rating : null;
}

function stepsText(a: ExportApp, t: Translate): string {
  return (a.steps ?? [])
    .map((s) => `${istStamp(s.ts)} ${t('issue.step.' + s.action)} (${role(t, s.role)})${s.note ? ': ' + s.note : ''}`)
    .join('\n');
}

/**
 * Applications workbook: one sheet with the main columns for every
 * application, then one sheet per type with all of its form fields.
 */
export function applicationsSheets(apps: ExportApp[], t: Translate): Sheet[] {
  const ok = apps.filter((a) => !a.tampered);
  const common: SheetColumn[] = [
    { header: t('xl.appNo') },
    { header: t('xl.type') },
    { header: t('xl.received') },
    { header: t('receipt.flat') },
    { header: t('xl.applicant') },
    { header: t('xl.mobile') },
    { header: t('xl.email') },
    { header: t('list.status') },
    { header: t('xl.paymentStatus') },
    { header: t('xl.amountPaid'), format: 'money' },
    { header: t('receipt.mode') },
    { header: t('receipt.reference') },
    { header: t('xl.decidedBy') },
    { header: t('receipt.approvedOn') },
    { header: t('xl.daysTaken'), format: 'int' },
    { header: t('xl.remarks'), width: 40 },
    { header: t('xl.documents'), format: 'int' },
  ];
  const commonRow = (a: ExportApp): Cell[] => [
    a.appNo,
    formType(a.type)?.label ?? a.type,
    istStamp(a.createdAt),
    a.applicant?.flatNo,
    a.applicant?.name,
    a.applicant?.mobile,
    a.applicant?.email,
    t('status.' + mainStatus(a)),
    a.paymentStatus && a.paymentStatus !== 'Not Required' ? t('status.' + a.paymentStatus) : '',
    a.payment?.amount ?? null,
    a.payment?.mode,
    a.payment?.reference,
    role(t, a.decidedByRole),
    istStamp(a.approvedAt),
    a.daysTaken !== undefined && a.daysTaken !== '' ? Number(a.daysTaken) : null,
    a.remarks,
    (a.files ?? []).filter((f) => !f.deleted).length,
  ];
  const sheets: Sheet[] = [{ name: t('xl.allApplications'), columns: common, rows: ok.map(commonRow) }];
  if (apps.length !== ok.length) {
    sheets[0].rows.push(...apps.filter((a) => a.tampered).map((a) => [a.appNo, formType(a.type)?.label ?? a.type, istStamp(a.createdAt), '', '', '', '', t('xl.tampered')]));
  }

  const types = [...new Set(ok.map((a) => a.type))];
  for (const type of types) {
    const form = formType(type);
    const keys = form?.fields.map((f) => f.key) ?? Object.keys(ok.find((a) => a.type === type)?.fields ?? {});
    const isIssue = form?.workflow === 'issue';
    const withLegacy = ok.some((a) => a.type === type && a.legacy && Object.keys(a.legacy).length > 0);
    const columns: SheetColumn[] = [
      { header: t('xl.appNo') },
      { header: t('xl.received') },
      { header: t('receipt.flat') },
      { header: t('xl.applicant') },
      { header: t('xl.mobile') },
      ...keys.map((k) => ({ header: cleanLabel(type, k) })),
      { header: t('list.status') },
      ...(isIssue
        ? [
            { header: t('xl.closedOn') },
            { header: t('xl.daysTaken'), format: 'int' as const },
            { header: t('xl.rating'), format: 'int' as const },
            { header: t('xl.feedback'), width: 30 },
            { header: t('issue.timeline'), width: 60 },
          ]
        : [
            { header: t('xl.amountPaid'), format: 'money' as const },
            { header: t('receipt.approvedOn') },
            ...(type === 'vehicleSticker' ? [{ header: t('xl.sticker') }] : []),
            ...(type === 'liftUsage' ? [{ header: t('xl.permit') }] : []),
            { header: t('xl.remarks'), width: 40 },
          ]),
      ...(withLegacy ? [{ header: t('detail.legacy'), width: 50 }] : []),
    ];
    const rows = ok
      .filter((a) => a.type === type)
      .map((a): Cell[] => {
        const fb = (a.feedbacks ?? []).filter((f) => f.comment).map((f) => f.comment).join('\n');
        return [
          a.appNo,
          istStamp(a.createdAt),
          a.applicant?.flatNo,
          a.applicant?.name,
          a.applicant?.mobile,
          ...keys.map((k) => fieldValue(type, k, a.fields?.[k])),
          t('status.' + mainStatus(a)),
          ...(isIssue
            ? [istStamp(a.closedAt), a.daysTaken ? Number(a.daysTaken) : null, lastRating(a), fb, stepsText(a, t)]
            : [
                a.payment?.amount ?? null,
                istStamp(a.approvedAt),
                ...(type === 'vehicleSticker' ? [a.stickerStatus ? t('status.' + a.stickerStatus) : ''] : []),
                ...(type === 'liftUsage' ? [a.permitStatus ? t('status.' + a.permitStatus) : ''] : []),
                a.remarks,
              ]),
          ...(withLegacy ? [legacyText(a)] : []),
        ];
      });
    sheets.push({ name: form?.label ?? type, columns, rows });
  }
  return sheets;
}

/** Old form answers as "Question: answer" lines. */
export function legacyText(a: ExportApp): string {
  return Object.entries(a.legacy ?? {}).map(([k, v]) => `${k}: ${v}`).join('\n');
}

/** Maintenance workbook: every flat's months, then every payment. */
export function duesSheets(d: DuesExport, t: Translate): Sheet[] {
  const months = d.year.months;
  const flats: Sheet = {
    name: t('xl.flats'),
    columns: [
      { header: t('receipt.flat') },
      { header: t('dues.blockFilter') },
      ...months.map((m) => ({ header: monthLabel(m), width: 10 })),
      { header: t('xl.monthsPending'), format: 'int' },
      { header: t('xl.paidThisYear'), format: 'money' },
      { header: t('dues.plan') },
    ],
    rows: d.year.flats.map((f) => [
      f.flatNo,
      f.flatNo.split('-')[0],
      ...months.map((_, i) => (f.paid.includes(i) ? t('dues.cell.paid') : i < d.year.dueCount ? t('dues.cell.due') : '')),
      f.pending,
      f.total,
      f.yearly ? t('dues.planName.Yearly') : f.paid.length ? t('dues.planName.Monthly') : '',
    ]),
  };
  const payments: Sheet = {
    name: t('dues.payments'),
    columns: [
      { header: t('xl.receiptNo') },
      { header: t('receipt.flat') },
      { header: t('dues.plan') },
      { header: t('dues.forMonths'), width: 28 },
      { header: t('dues.amount'), format: 'money' },
      { header: t('receipt.mode') },
      { header: t('receipt.reference') },
      { header: t('receipt.receivedOn') },
      { header: t('list.status') },
      { header: t('xl.recordedBy') },
      { header: t('xl.notes'), width: 30 },
      { header: t('xl.voidReason'), width: 30 },
    ],
    rows: d.payments.map((p) => [
      p.paymentId,
      p.flatNo,
      t('dues.planName.' + p.plan),
      monthsSummary(p.months, p.fy, t),
      p.amount,
      p.mode,
      p.reference,
      p.receivedOn,
      duesStatusText(p.status, t),
      role(t, p.recordedByRole),
      p.notes,
      p.status === 'Rejected' ? p.rejectReason : p.voidReason,
    ]),
  };
  return [flats, payments];
}

/** Paid / Void / Waiting for confirmation / Not accepted. */
export function duesStatusText(status: string, t: Translate): string {
  switch (status) {
    case 'Void':
      return t('dues.void');
    case 'Pending':
      return t('dues.waitingList');
    case 'Rejected':
      return t('dues.rejectedList');
    default:
      return t('dues.paid');
  }
}

/** Safe part of a file or folder name inside the backup ZIP. */
export function safeName(name: string, max = 80): string {
  const cleaned = (name || 'file')
    .normalize('NFKC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_')
    .replace(/^\.+/, '_')
    .trim();
  return (cleaned || 'file').slice(0, max);
}
