import { FormControl } from '@angular/forms';

import {
  EMAIL_PATTERN, NAME_PATTERN, applyMask, emailValidator, flatValidator, formatVehicle, maskMobile, maskVehicle,
  mobileValidator, normaliseMobile, normaliseVehicle, vehicleValidator,
} from './formats';

describe('input formats', () => {
  it('normalises Indian mobile numbers', () => {
    expect(normaliseMobile('+91 98765 43210')).toBe('9876543210');
    expect(normaliseMobile('098765-43210')).toBe('9876543210');
    expect(normaliseMobile('9876543210')).toBe('9876543210');
  });

  it('validates mobile numbers', () => {
    expect(mobileValidator(new FormControl('+91 98765 43210'))).toBeNull();
    expect(mobileValidator(new FormControl('5876543210'))).toEqual({ pattern: true });
    expect(mobileValidator(new FormControl('98765'))).toEqual({ pattern: true });
    expect(mobileValidator(new FormControl(''))).toBeNull();
  });

  it('validates vehicle numbers in state and BH series', () => {
    for (const ok of ['GJ 01 AB 1234', 'gj-1-a-1234', 'GJ01AB1234', '22 BH 1234 AB', 'MH12 1234']) {
      expect(vehicleValidator(new FormControl(ok))).withContext(ok).toBeNull();
    }
    for (const bad of ['GJ01AB123', '1234', 'GUJ 01 AB 1234', '22 BH 1234']) {
      expect(vehicleValidator(new FormControl(bad))).withContext(bad).toEqual({ pattern: true });
    }
  });

  it('formats vehicle numbers for display', () => {
    expect(normaliseVehicle('gj 01.ab-1234')).toBe('GJ01AB1234');
    expect(formatVehicle('gj01ab1234')).toBe('GJ 01 AB 1234');
    expect(formatVehicle('22bh1234ab')).toBe('22 BH 1234 AB');
    expect(formatVehicle('MH121234')).toBe('MH 12 1234');
  });

  it('validates email addresses', () => {
    expect(emailValidator(new FormControl(' ravi.shah@example.com '))).toBeNull();
    expect(emailValidator(new FormControl('ravi@'))).toEqual({ pattern: true });
    expect(EMAIL_PATTERN.test('a b@example.com')).toBeFalse();
  });

  it('validates names and flats', () => {
    expect(NAME_PATTERN.test('Ravi Shah')).toBeTrue();
    expect(NAME_PATTERN.test('R')).toBeFalse();
    expect(NAME_PATTERN.test('Ravi123')).toBeFalse();
    expect(flatValidator(new FormControl('A-101'))).toBeNull();
    expect(flatValidator(new FormControl('A-105'))).toEqual({ flat: true });
  });

  it('masks a mobile number while it is typed', () => {
    expect(maskMobile('98765')).toBe('98765');
    expect(maskMobile('987654')).toBe('98765 4');
    expect(maskMobile('9876543210')).toBe('98765 43210');
    expect(maskMobile('98765432109')).toBe('98765 43210');
    expect(maskMobile('+91 98765-43210')).toBe('98765 43210');
    expect(maskMobile('098765 43210')).toBe('98765 43210');
    expect(maskMobile('98a76')).toBe('9876');
    expect(mobileValidator(new FormControl(maskMobile('9876543210')))).toBeNull();
  });

  it('masks a vehicle number while it is typed', () => {
    expect(maskVehicle('g')).toBe('G');
    expect(maskVehicle('gj0')).toBe('GJ 0');
    expect(maskVehicle('gj01ab1234')).toBe('GJ 01 AB 1234');
    expect(maskVehicle('GJ-01-AB-1234')).toBe('GJ 01 AB 1234');
    expect(maskVehicle('gj1a1234')).toBe('GJ 1 A 1234');
    expect(maskVehicle('22bh1234ab')).toBe('22 BH 1234 AB');
    expect(maskVehicle('GJ01AB12345678')).toBe('GJ 01 AB 1234');
    expect(vehicleValidator(new FormControl(maskVehicle('gj01ab1234')))).toBeNull();
    expect(applyMask('upper', 'abc')).toBe('ABC');
    expect(applyMask('digits', '12a3')).toBe('123');
  });
});
