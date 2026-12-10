import config from './form-config.json';
import { EMAIL_PATTERN, MOBILE_PATTERN, NAME_PATTERN, VEHICLE_PATTERN } from '../../core/society/formats';

/**
 * Typed access to form-config.json, the single definition of every
 * application form. The backend validates against a generated copy of the
 * same file (scripts/gen-forms.js), so the app and server always agree.
 */

export type FieldType = 'select' | 'textarea' | 'text' | 'date' | 'mobile' | 'vehicleNo' | 'personName' | 'email';
export type FileKind = 'image' | 'pdf';

export interface FieldSpec {
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  options?: string[];
  maxLength?: number;
  minDaysFromToday?: number;
  after?: string;
  notBefore?: string;
  hint?: string;
}

export interface FileSpec {
  key: string;
  label: string;
  accept: FileKind[];
  required: boolean;
  max: number;
}

export interface FormType {
  label: string;
  description: string;
  icon: string;
  workflow: 'approval' | 'issue';
  payment: 'required' | 'optional' | 'notRequired' | 'setting:liftDeposit';
  /** What the payment is called, for example "Lift deposit". */
  paymentLabel: string;
  /** What the approval receipt shows (null: no receipt, e.g. complaints). */
  receipt: ReceiptSpec | null;
  fields: FieldSpec[];
  files: FileSpec[];
}

export interface ReceiptSpec {
  title: string;
  /** Show the applicant's name (false for vehicle stickers: only vehicle details). */
  showApplicant: boolean;
  /** Field keys on the receipt and in the approval email. */
  fields: string[];
}

export interface FormConfig {
  version: number;
  society: { name: string; blocks: string[]; floors: number; flatsPerFloor: number };
  limits: { filesPerApplication: number; imageMaxKb: number; pdfMaxMb: number };
  types: Record<string, FormType>;
}

export const FORM_CONFIG = config as FormConfig;

export const APPLICATION_TYPES = Object.keys(FORM_CONFIG.types);

export function formType(type: string): FormType | null {
  return Object.prototype.hasOwnProperty.call(FORM_CONFIG.types, type) ? FORM_CONFIG.types[type] : null;
}

/** Label of a field, for showing stored values on the detail screen. */
export function fieldLabel(type: string, key: string): string {
  return formType(type)?.fields.find((f) => f.key === key)?.label ?? key;
}

/** Patterns the server also uses (checked after normalising, see core/society/formats.ts). */
export const FIELD_PATTERNS: Partial<Record<FieldType, RegExp>> = {
  mobile: MOBILE_PATTERN,
  vehicleNo: VEHICLE_PATTERN,
  personName: NAME_PATTERN,
  email: EMAIL_PATTERN,
};

/** Today's date in India as yyyy-MM-dd (the server uses the same rule). */
export function todayIst(now: number = Date.now()): string {
  return new Date(now + 330 * 60 * 1000).toISOString().slice(0, 10);
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(isoDate + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
