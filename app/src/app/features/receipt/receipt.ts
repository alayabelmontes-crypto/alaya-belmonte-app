import { formatVehicle } from '../../core/society/formats';
import { SOCIETY } from '../../core/society/society';
import { ApplicationDetail } from '../applications/application.model';
import { fieldLabel, formType } from '../applications/form-config';

/**
 * The approval receipt of an application, built once and drawn three ways:
 * on screen, as a PDF (receipt-pdf.ts) and printed. What it shows comes from
 * form-config.json ("receipt"): a vehicle sticker shows only the vehicle.
 */

export interface ReceiptLine {
  label: string;
  value: string;
}

export interface Receipt {
  society: string;
  title: string;
  typeLabel: string;
  appNo: string;
  /** Word on the stamp in the header, e.g. "Approved", "Paid", "Void". */
  stamp: string;
  /** "Approved on" / "Received on" before the date. */
  dateLabel: string;
  approvedOn: string;
  approvedBy: string;
  /** Shown as void (a cancelled maintenance entry). */
  void?: boolean;
  details: ReceiptLine[];
  payment: ReceiptLine[];
  remarks: string;
  /** Text of the QR code (lift permit, or the committee's verify link), or null. */
  qrText: string | null;
  /** Caption under the QR code. */
  qrCaption: string;
  note: string;
  fileName: string;
}

export type Translate = (key: string, params?: Record<string, string | number>) => string;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-12" -> "12 Dec 2026". */
export function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : (iso ?? '');
}

/** ISO timestamp -> "9 Dec 2026, 2:30 PM" in India time. */
export function formatDateTime(iso: string): string {
  const t = Date.parse(iso ?? '');
  if (isNaN(t)) return iso ?? '';
  const d = new Date(t + 330 * 60 * 1000);
  const h = d.getUTCHours();
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${h % 12 || 12}:${min} ${h < 12 ? 'AM' : 'PM'}`;
}

/** 300000 -> "₹3,00,000" (Indian grouping). The PDF passes "Rs. " because its font has no ₹. */
export function formatRupees(amount: number, symbol = '₹'): string {
  const s = String(Math.round(amount || 0));
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3);
  return symbol + (rest ? rest.replace(/\B(?=(\d{2})+$)/g, ',') + ',' : '') + last3;
}

/** Public address of the app (used in QR codes; the native app has no web address of its own). */
export const PUBLIC_APP_URL = 'https://alaya-belmonte-app.alayabelmontes.workers.dev';

export function appOrigin(loc: { origin: string; protocol: string } = location): string {
  return /^https?:$/.test(loc.protocol) ? loc.origin : PUBLIC_APP_URL;
}

/** Text of the permit QR code: a link to the app's scanner, so any phone camera can open it. */
export function permitQrText(code: string, origin: string): string {
  return `${origin.replace(/\/+$/, '')}/scan?code=${encodeURIComponent(code)}`;
}

/** Link in the "verify" QR on letters and maintenance receipts (opens the committee's verify page). */
export function verifyQrText(code: string, origin: string): string {
  return `${origin.replace(/\/+$/, '')}/verify?code=${encodeURIComponent(code)}`;
}

/** The permit code inside a scanned QR text (a link or the bare code), or the text as typed. */
export function permitCodeFrom(text: string): string {
  const raw = (text ?? '').trim();
  const m = /[?&]code=([^&#\s]+)/.exec(raw);
  return m ? decodeURIComponent(m[1]) : raw;
}

/** Builds the receipt, or null when the application is not approved or its type has none. */
export function buildReceipt(app: ApplicationDetail, t: Translate, origin: string, currency = '₹'): Receipt | null {
  const form = formType(app.type);
  const spec = form?.receipt;
  if (!form || !spec || app.finalStatus !== 'Approved') return null;

  const details: ReceiptLine[] = [{ label: t('receipt.flat'), value: app.applicant.flatNo }];
  if (spec.showApplicant && app.applicant.name) {
    details.push({ label: t('receipt.applicant'), value: app.applicant.name });
  }
  // Every detail of the application (the email to the resident keeps the short list in spec.fields).
  for (const field of form.fields) {
    const key = field.key;
    const raw = app.fields[key];
    if (!raw) continue;
    const value = field.type === 'date' ? formatDate(raw) : field.type === 'vehicleNo' ? formatVehicle(raw) : raw;
    details.push({ label: fieldLabel(app.type, key).replace(/\s*\(optional\)$/i, ''), value });
  }

  const payment: ReceiptLine[] = [];
  if (app.payment) {
    const label = form.paymentLabel || t('receipt.payment');
    payment.push({ label: t('receipt.amountReceived', { label }), value: formatRupees(app.payment.amount, currency) });
    payment.push({ label: t('receipt.mode'), value: app.payment.mode });
    if (app.payment.reference) payment.push({ label: t('receipt.reference'), value: app.payment.reference });
    payment.push({ label: t('receipt.receivedOn'), value: formatDateTime(app.payment.receivedAt) });
  }

  const permit = app.permit && app.permit.status === 'Active' ? app.permit : null;
  return {
    society: SOCIETY.name,
    title: spec.title,
    typeLabel: form.label,
    appNo: app.appNo,
    stamp: t('status.Approved'),
    dateLabel: t('receipt.approvedOn'),
    approvedOn: app.approvedAt ? formatDateTime(app.approvedAt) : '',
    approvedBy: app.decidedByRole ? t('receipt.by', { role: t('role.' + app.decidedByRole) }) : '',
    details,
    payment,
    remarks: app.remarks || '',
    // A lift permit keeps the guard's QR (the committee can scan it too); other letters get the verify QR.
    qrText: permit ? permitQrText(permit.code, origin) : app.verifyCode ? verifyQrText(app.verifyCode, origin) : null,
    qrCaption: permit ? t('receipt.qrCaption') : t('receipt.qrVerifyCaption'),
    note: permit ? t('receipt.liftNote') : t('receipt.note'),
    fileName: `${app.appNo}-receipt.pdf`,
  };
}
