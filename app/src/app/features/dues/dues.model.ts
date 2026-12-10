import { Role } from '../../core/models/role';
import { PaymentMode } from '../applications/application.model';
import { Receipt, Translate, formatDate, formatRupees, verifyQrText } from '../receipt/receipt';

/**
 * Society maintenance dues. The year is the Indian financial year (April to
 * March), written "2026-27". Months are "yyyy-MM" keys; a flat's paid months
 * are given as indexes 0-11 (0 = April).
 */

export type DuesPlan = 'Monthly' | 'Yearly';
export const DUES_PLANS: readonly DuesPlan[] = ['Monthly', 'Yearly'];

export type Occupancy = 'Owner' | 'Tenant';
export const OCCUPANCIES: readonly Occupancy[] = ['Owner', 'Tenant'];

/** Ways a resident can report an online payment (cash is paid at the office). */
/** How a resident says they paid: online, or cash / cheque given at the society office. */
export const RESIDENT_PAY_MODES = ['UPI', 'Bank transfer', 'Cash', 'Cheque'] as const;
/** Modes for "Pay now": the resident pays the society's UPI ID or bank account from the app. */
export const ONLINE_PAY_MODES = ['UPI', 'Bank transfer'] as const;
export type ResidentPayMode = (typeof RESIDENT_PAY_MODES)[number];

export interface DuesRate {
  monthly: number;
  /** The full year paid at once (12 - discountMonths months). */
  yearly: number;
}

export interface DuesAmounts {
  owner: DuesRate;
  tenant: DuesRate;
  /** Months free when the full year is paid at once. */
  discountMonths: number;
}

 /**
 * Last dates and late fees, set by the chairman or secretary. A month is due
 * by monthlyDueDay; the full year by yearlyDueDate (MM-DD inside the year).
 * After that, a fee per day late. The server calculates the same again.
 */
export interface DuesRules {
  monthlyDueDay: number;
  yearlyDueDate: string;
  monthlyLateFee: number;
  yearlyLateFee: number;
  /** First month (yyyy-MM) late fees apply to; '' = every month. */
  lateFeeFrom: string;
}

/** Maintenance settings the chairman or secretary edit. */
export interface DuesSettingsValues extends DuesRules {
  ownerMonthly: number;
  tenantMonthly: number;
  yearlyDiscountMonths: number;
}

export interface DuesSettings {
  values: DuesSettingsValues;
  /** Chairman and secretary may change them; the admin only sees them. */
  canEdit: boolean;
  changed?: string[];
}

export interface LateItem {
  /** Month key, or 'year' for the full year. */
  month: string;
  dueOn: string;
  days: number;
  fee: number;
}

export interface LateFee {
  total: number;
  items: LateItem[];
}

export type DuesStatus = 'Active' | 'Void' | 'Pending' | 'Rejected';

/** Who records, voids and approves payments. */
export const DUES_RECORD_ROLES: readonly Role[] = ['chairman', 'secretary', 'admin'];

export interface FlatDues {
  flatNo: string;
  paid: number[];
  yearly: boolean;
  pending: number;
  total: number;
  /** Months of a reported payment waiting for the committee. */
  waiting?: number[];
  /** The flat's confirmed occupancy ('' = not known: owner rate is used). */
  occupancy?: Occupancy | '';
}

export interface DuesOverview {
  fy: string;
  currentFy: string;
  months: string[];
  dueCount: number;
  amounts: DuesAmounts;
  rules?: DuesRules;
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
  status: DuesStatus;
  receivedOn: string;
  createdAt: string;
  mode: PaymentMode;
  reference: string;
  notes?: string;
  recordedByRole: string;
  voidReason: string;
  voidedAt: string;
  occupancy: Occupancy | '';
  /** Reported by a resident (paid online), not entered by the office. */
  submittedByResident: boolean;
  /** Screenshot of the payment, if the resident added one. */
  proofFileId: string;
  reviewedByRole: string;
  reviewedAt: string;
  rejectReason: string;
  /** File the office added when approving or recording ('' = none). */
  officeFileId?: string;
  /** Late fee included in amount (0 = none). */
  lateFee?: number;
  /** What the rules said (the office may have waived part of it). */
  lateFeeCalculated?: number;
  /** "2026-05:12" = May was 12 days late ('year:5' for the full year). */
  lateDays?: string[];
  /** In the committee's list: reported by the signed-in user (they may still approve it; that is marked). */
  mine?: boolean;
  /** Approved or rejected by the same person who reported it. */
  selfReviewed?: boolean;
  /** Signed code for the verify QR on the receipt (active payments only). */
  verifyCode?: string;
}

/** Owner or tenant, as the resident said ('' = not given yet). */
export interface OccupancyState {
  value: Occupancy | '';
}

export interface UpiPayee {
  id: string;
  name: string;
}

export interface FlatYear {
  fy: string;
  currentFy: string;
  flatNo: string;
  months: string[];
  paid: number[];
  /** Months of a reported payment waiting for the committee. */
  waiting: number[];
  pending: number[];
  dueCount: number;
  amounts: DuesAmounts;
  rules?: DuesRules;
  payments: DuesPayment[];
  tampered: number;
  /** Residents: their own choice; committee: the flat's confirmed occupancy. */
  occupancy: OccupancyState;
  /** Residents only: where to pay online (null = online payment not set up). */
  upi?: UpiPayee | null;
  /** Committee: the signed-in user may approve / reject reported payments. */
  canReview?: boolean;
}

export interface DuesInbox {
  payments: DuesPayment[];
  /** Chairman and secretary may approve payments; the admin only sees them. */
  canReview: boolean;
  tampered: number;
}

export interface SubmitDuesRequest {
  fy: string;
  plan: DuesPlan;
  months?: string;
  mode: ResidentPayMode;
  /** Only when the resident has not said yet whether they own or rent the flat. */
  occupancy?: Occupancy;
  reference?: string;
  paidOn?: string;
  proofFileId?: string;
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
  occupancy?: Occupancy;
  /** Late fee collected (included in amount). */
  lateFee?: number;
  /** Optional office file staged with uploadOfficeFile. */
  fileId?: string;
}

export function rateFor(amounts: DuesAmounts, occupancy: Occupancy | ''): DuesRate {
  return occupancy === 'Tenant' ? amounts.tenant : amounts.owner;
}

/** The amount for a payment: the year's price, or months x the monthly rate. */
export function duesAmount(amounts: DuesAmounts, occupancy: Occupancy | '', plan: DuesPlan, monthCount: number): number {
  const r = rateFor(amounts, occupancy);
  return plan === 'Yearly' ? r.yearly : r.monthly * monthCount;
}

/** No late fee rules (older server, or none set). */
export const NO_LATE_RULES: DuesRules = { monthlyDueDay: 31, yearlyDueDate: '03-31', monthlyLateFee: 0, yearlyLateFee: 0, lateFeeFrom: '' };

function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function iso(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Last date to pay a month ("2026-06", day 31 -> "2026-06-30"). */
export function monthDueOn(key: string, dueDay: number): string {
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(5, 7));
  return iso(y, m, Math.min(dueDay, daysIn(y, m)));
}

/** Last date to pay the full year: MM-DD inside the year (January to March in its second calendar year). */
export function yearDueOn(fy: string, monthDay: string): string {
  const start = Number(fy.slice(0, 4));
  const m = Number(monthDay.slice(0, 2));
  const y = m >= 4 ? start : start + 1;
  return iso(y, m, Math.min(Number(monthDay.slice(3, 5)), daysIn(y, m)));
}

/** Whole days from dueOn to a later paidOn (0 when not later). */
export function daysLate(dueOn: string, paidOn: string): number {
  const t = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  return Math.max(0, Math.round((t(paidOn) - t(dueOn)) / 86400000));
}

/** Late fee of a payment made on paidOn (the same rule as the server). */
export function lateFeeFor(fy: string, plan: DuesPlan, monthKeys: string[], paidOn: string, rules: DuesRules | undefined): LateFee {
  const r = rules ?? NO_LATE_RULES;
  const items: LateItem[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn ?? '')) return { total: 0, items };
  if (plan === 'Yearly') {
    const dueOn = yearDueOn(fy, r.yearlyDueDate);
    const days = daysLate(dueOn, paidOn);
    if (days > 0 && r.yearlyLateFee > 0 && (!r.lateFeeFrom || dueOn.slice(0, 7) >= r.lateFeeFrom)) {
      items.push({ month: 'year', dueOn, days, fee: days * r.yearlyLateFee });
    }
  } else {
    for (const k of monthKeys) {
      const dueOn = monthDueOn(k, r.monthlyDueDay);
      const days = daysLate(dueOn, paidOn);
      if (days > 0 && r.monthlyLateFee > 0 && (!r.lateFeeFrom || k >= r.lateFeeFrom)) {
        items.push({ month: k, dueOn, days, fee: days * r.monthlyLateFee });
      }
    }
  }
  return { total: items.reduce((sum, i) => sum + i.fee, 0), items };
}

/** "10th", "1st", "22nd". */
export function ordinal(n: number): string {
  const v = n % 100;
  const suffix = v >= 11 && v <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

/** "04-30" -> "30 Apr". */
export function monthDayLabel(monthDay: string): string {
  const m = /^(\d{2})-(\d{2})$/.exec(monthDay ?? '');
  return m ? `${Number(m[2])} ${MONTHS[Number(m[1]) - 1]}` : monthDay;
}

/**
 * UPI payment link (opens GPay, PhonePe, Paytm, BHIM...) with the amount and
 * a note the society can match: "Maintenance A-101 2026-27 Apr-Jun".
 */
export function upiLink(payee: UpiPayee, amount: number, note: string): string {
  const q = [
    ['pa', payee.id],
    ['pn', payee.name],
    ['am', amount.toFixed(2)],
    ['cu', 'INR'],
    ['tn', note.slice(0, 80)],
  ]
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  return `upi://pay?${q}`;
}

/**
 * What is wrong with a payment reference, by mode (null = fine or empty):
 *  - 'chars': only letters, digits, space, - and / are allowed;
 *  - 'cheque': an Indian cheque number is exactly 6 digits;
 *  - 'short': a bank (NEFT / IMPS / RTGS) reference has at least 6 characters;
 *  - 'utr': a UPI reference is usually 12 digits (a warning only, it is still sent).
 * A cash receipt number can be short ("57").
 */
export type ReferenceProblem = 'chars' | 'cheque' | 'short' | 'utr';

export function referenceProblem(value: string, mode: ResidentPayMode): ReferenceProblem | null {
  const v = value.trim();
  if (!v) return null;
  if (!/^[A-Za-z0-9\-/ ]{1,40}$/.test(v)) return 'chars';
  if (mode === 'Cheque') return /^\d{6}$/.test(v) ? null : 'cheque';
  if (mode === 'Bank transfer' && v.replace(/\s/g, '').length < 6) return 'short';
  if (mode === 'UPI' && !/^\d{12}$/.test(v.replace(/\s/g, ''))) return 'utr';
  return null;
}

/** Problems that stop the payment from being sent ('utr' is only a warning). */
export function blocksSending(problem: ReferenceProblem | null): boolean {
  return problem === 'chars' || problem === 'cheque' || problem === 'short';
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

/** Short note for the UPI app, plain ASCII (some UPI apps refuse other characters): "Maintenance A-101 2026-27 Apr-Jun 2026". */
export function upiNote(flatNo: string, fy: string, keys: string[], t: Translate): string {
  return `Maintenance ${flatNo} ${fy} ${monthsSummary(keys, fy, t)}`.replace(/[–—]/g, '-').replace(/[^\x20-\x7e]/g, '');
}

/** Receipt of a maintenance payment (on screen, PDF, print). */
export function buildDuesReceipt(p: DuesPayment, t: Translate, societyName: string, currency = '₹', origin = ''): Receipt {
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
      ...(p.occupancy ? [{ label: t('dues.occupancy'), value: t('dues.occ.' + p.occupancy) }] : []),
      { label: t('dues.year'), value: p.fy },
      { label: t('dues.plan'), value: t('dues.planName.' + p.plan) },
      { label: t('dues.forMonths'), value: monthsSummary(p.months, p.fy, t) },
    ],
    payment: [
      ...(p.lateFee
        ? [
            { label: t('dues.maintenance'), value: formatRupees(p.amount - p.lateFee, currency) },
            { label: t('dues.lateFee'), value: formatRupees(p.lateFee, currency) },
          ]
        : []),
      { label: t('dues.amount'), value: formatRupees(p.amount, currency) },
      { label: t('receipt.mode'), value: p.mode },
      ...(p.reference ? [{ label: t('receipt.reference'), value: p.reference }] : []),
      { label: t('receipt.receivedOn'), value: formatDate(p.receivedOn) },
    ],
    remarks: isVoid ? t('dues.voidNote', { reason: p.voidReason }) : '',
    qrText: p.verifyCode && origin ? verifyQrText(p.verifyCode, origin) : null,
    qrCaption: t('receipt.qrVerifyCaption'),
    note: t('dues.receiptNote'),
    fileName: `${p.paymentId}-maintenance-receipt.pdf`,
  };
}
