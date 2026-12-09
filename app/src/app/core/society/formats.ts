import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

import { isFlat } from './society';

/**
 * Input formats, shared by every form. The server applies the same rules
 * (backend/forms.gs and validate.gs) and is the one that decides.
 */
export const NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M} .'-]{1,79}$/u;
export const MOBILE_PATTERN = /^[6-9][0-9]{9}$/;
export const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;
/** State series GJ01AB1234 / GJ1A1234, or Bharat series 22BH1234AB (spaces removed). */
export const VEHICLE_PATTERN = /^(?:[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}|[0-9]{2}BH[0-9]{4}[A-Z]{1,2})$/;

/** "+91 98765-43210" or "098765 43210" -> "9876543210". */
export function normaliseMobile(value: string): string {
  let digits = (value ?? '').replace(/[\s\-()]/g, '').replace(/^\+/, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}

export function normaliseVehicle(value: string): string {
  return (value ?? '').toUpperCase().replace(/[\s\-.]/g, '');
}

/** "GJ01AB1234" -> "GJ 01 AB 1234"; "22BH1234AB" -> "22 BH 1234 AB". For display. */
export function formatVehicle(value: string): string {
  const v = normaliseVehicle(value);
  const bh = /^(\d{2})(BH)(\d{4})([A-Z]{1,2})$/.exec(v);
  if (bh) return bh.slice(1).join(' ');
  const st = /^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{4})$/.exec(v);
  if (st) return st.slice(1).filter(Boolean).join(' ');
  return v;
}

/** Validators that check the normalised value, so "+91 98765 43210" is accepted. */
export const mobileValidator: ValidatorFn = (c: AbstractControl): ValidationErrors | null =>
  !c.value || MOBILE_PATTERN.test(normaliseMobile(c.value)) ? null : { pattern: true };

export const vehicleValidator: ValidatorFn = (c: AbstractControl): ValidationErrors | null =>
  !c.value || VEHICLE_PATTERN.test(normaliseVehicle(c.value)) ? null : { pattern: true };

export const emailValidator: ValidatorFn = (c: AbstractControl): ValidationErrors | null =>
  !c.value || EMAIL_PATTERN.test(String(c.value).trim()) ? null : { pattern: true };

export const flatValidator: ValidatorFn = (c: AbstractControl): ValidationErrors | null =>
  !c.value || isFlat(c.value) ? null : { flat: true };
