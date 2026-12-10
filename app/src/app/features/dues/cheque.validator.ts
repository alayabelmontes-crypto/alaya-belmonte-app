import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

/**
 * Form-group check: paid by cheque -> the 6-digit cheque number is needed (a
 * photo of the cheque is optional). With amountKey, only when an amount is
 * entered (an optional fee left empty sends no payment).
 */
export function chequeNumberValidator(modeKey = 'mode', referenceKey = 'reference', amountKey?: string): ValidatorFn {
  return (group: AbstractControl): ValidationErrors | null => {
    if (group.get(modeKey)?.value !== 'Cheque') return null;
    if (amountKey) {
      const amount = group.get(amountKey)?.value;
      if (amount === null || amount === undefined || String(amount).trim() === '') return null;
    }
    return /^\d{6}$/.test(String(group.get(referenceKey)?.value ?? '').trim()) ? null : { chequeNumber: true };
  };
}
