import { PaymentMode } from '../applications/application.model';
import { Receipt, Translate, formatDate, formatRupees } from '../receipt/receipt';

/**
 * Society maintenance dues. The year is the Indian financial year (April to
 * March), written "2026-27". Months are "yyyy-MM" keys; a flat's paid months
 * are given as indexes 0-11 (0 = April).
 */

export type DuesPlan = 'Monthly' | 'Yearly';
export const DUES_PLANS: readonly DuesPlan[] = ['Monthly', 'Yearly'];

export interface DuesAmounts {
  monthly: number;
  yearly: number;
}

export interface FlatDues {
  flatNo: string;
  paid: number[];
  yearly: boolean;
  pending: number;
  total: number;
}

export interface DuesOverview {
  fy: string;
  currentFy: string;
  months: string[];
  dueCount: number;
  amounts: DuesAmounts;
  flats: FlatDues[];
  collected: number;
  tampered: number;
}

export interface DuesPayment {
  paymentId: string;
  fy: string;
  flatNo: string;
  plan: DuesPlan;
  months: string[];
  amount: number;
  status: 'Active' | 'Void';
  receivedOn: string;
  createdAt: string;
  mode: PaymentMode;
  reference: string;
  notes?: string;
  recordedByRole: string;
  voidReason: string;
  voidedAt: string;
}

export interface FlatYear {
  fy: string;
  currentFy: string;
  flatNo: string;
  months: string[];
  paid: number[];
  pending: number[];
  dueCount: number;
  amounts: DuesAmounts;
  payments: DuesPayment[];
  tampered: number;
}

export interface RecordDuesRequest {
  fy: string;
  flatNo: string;
  plan: DuesPlan;
  months?: string;
  amount: number;
  mode: PaymentMode;
  reference?: string;
  receivedOn?: string;
  notes?: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-04" -> "Apr 2026" (or "Apr" when short). */
export function monthLabel(key: string, short = false): string {
  const m = /^(\d{4})-(\d{2})$/.exec(key ?? '');
  if (!m) return key ?? '';
  const name = MONTHS[Number(m[2]) - 1];
  return short ? name : `${name} ${m[1]}`;
}

/** Financial year of a date in India: April starts a new year. */
export function fyOf(isoDate: string): string {
  const y = Number(isoDate.slice(0, 4));
  const start = Number(isoDate.slice(5, 7)) >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Years to choose from: next year, this year and the three before. */
export function fyOptions(currentFy: string): string[] {
  const start = Number(currentFy.slice(0, 4));
  return [1, 0, -1, -2, -3].map((d) => {
    const s = start + d;
    return `${s}-${String((s + 1) % 100).padStart(2, '0')}`;
  });
}

/** The 12 month keys of a year. */
export function fyMonths(fy: string): string[] {
  const start = Number(fy.slice(0, 4));
  return Array.from({ length: 12 }, (_, i) => {
    const m = 4 + i;
    return `${m > 12 ? start + 1 : start}-${String(m > 12 ? m - 12 : m).padStart(2, '0')}`;
  });
}

/** "Apr–Jun 2026", "Apr 2026, Jul 2026" or "Full year 2026-27". */
export function monthsSummary(keys: string[], fy: string, t: Translate): string {
  if (keys.length === 12) return t('dues.fullYear', { fy });
  const sorted = [...keys].sort();
  const runs: string[][] = [];
  for (const k of sorted) {
    const last = runs[runs.length - 1];
    const prev = last?.[last.length - 1];
    if (prev && nextMonth(prev) === k) last.push(k);
    else runs.push([k]);
  }
  return runs
    .map((r) => (r.length === 1 ? monthLabel(r[0]) : `${monthLabel(r[0], r[0].slice(0, 4) === r[r.length - 1].slice(0, 4))}–${monthLabel(r[r.length - 1])}`))
    .join(', ');
}

function nextMonth(key: string): string {
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/** One-line state of a flat for the year. */
export function flatState(f: { yearly: boolean; pending: number; paid: number[] }): 'yearly' | 'pending' | 'paid' | 'none' {
  if (f.yearly) return 'yearly';
  if (f.pending > 0) return 'pending';
  return f.paid.length ? 'paid' : 'none';
}

/** Receipt of a maintenance payment (on screen, PDF, print). */
export function buildDuesReceipt(p: DuesPayment, t: Translate, societyName: string, currency = '₹'): Receipt {
  const isVoid = p.status === 'Void';
  return {
    society: societyName,
    title: t('dues.receiptTitle'),
    typeLabel: t('dues.receiptType'),
    appNo: p.paymentId,
    stamp: isVoid ? t('dues.void') : t('dues.paid'),
    dateLabel: t('receipt.receivedOn'),
    approvedOn: formatDate(p.receivedOn),
    approvedBy: p.recordedByRole ? t('dues.recordedBy', { role: t('role.' + p.recordedByRole) }) : '',
    void: isVoid,
    details: [
      { label: t('receipt.flat'), value: p.flatNo },
      { label: t('dues.year'), value: p.fy },
      { label: t('dues.plan'), value: t('dues.planName.' + p.plan) },
      { label: t('dues.forMonths'), value: monthsSummary(p.months, p.fy, t) },
    ],
    payment: [
      { label: t('dues.amount'), value: formatRupees(p.amount, currency) },
      { label: t('receipt.mode'), value: p.mode },
      ...(p.reference ? [{ label: t('receipt.reference'), value: p.reference }] : []),
      { label: t('receipt.receivedOn'), value: formatDate(p.receivedOn) },
    ],
    remarks: isVoid ? t('dues.voidNote', { reason: p.voidReason }) : '',
    qrText: null,
    note: t('dues.receiptNote'),
    fileName: `${p.paymentId}-maintenance-receipt.pdf`,
  };
}
