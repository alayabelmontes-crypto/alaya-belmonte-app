import { APPLICATION_TYPES, FIELD_PATTERNS, FORM_CONFIG, addDays, fieldLabel, formType, todayIst } from './form-config';

describe('form-config', () => {
  it('has the five services', () => {
    expect(APPLICATION_TYPES).toEqual(['maintenance', 'vehicleSticker', 'rentAgreement', 'liftUsage', 'issue']);
    expect(formType('issue')?.workflow).toBe('issue');
    expect(formType('nope')).toBeNull();
    expect(formType('constructor')).toBeNull();
  });

  it('every field and file spec is well formed', () => {
    for (const type of APPLICATION_TYPES) {
      const form = formType(type)!;
      const keys = new Set<string>();
      for (const f of form.fields) {
        expect(keys.has(f.key)).withContext(type + '.' + f.key + ' duplicated').toBeFalse();
        keys.add(f.key);
        if (f.type === 'select') expect(f.options?.length).withContext(f.key).toBeGreaterThan(0);
        if (f.after) expect(form.fields.some((o) => o.key === f.after)).toBeTrue();
        if (f.notBefore) expect(form.fields.some((o) => o.key === f.notBefore)).toBeTrue();
      }
      const files = form.files.reduce((n, s) => n + s.max, 0);
      expect(files).toBeLessThanOrEqual(FORM_CONFIG.limits.filesPerApplication);
    }
  });

  it('labels and patterns', () => {
    expect(fieldLabel('vehicleSticker', 'vehicleNumber')).toContain('Vehicle number');
    expect(fieldLabel('vehicleSticker', 'unknownKey')).toBe('unknownKey');
    expect(FIELD_PATTERNS.mobile!.test('9876543210')).toBeTrue();
    expect(FIELD_PATTERNS.mobile!.test('1234567890')).toBeFalse();
    expect(FIELD_PATTERNS.vehicleNo!.test('GJ01AB1234')).toBeTrue();
    expect(FIELD_PATTERNS.vehicleNo!.test('22BH1234AB')).toBeTrue();
    expect(FIELD_PATTERNS.email!.test('a.b@example.com')).toBeTrue();
    expect(FIELD_PATTERNS.vehicleNo!.test('HELLO')).toBeFalse();
  });

  it('dates use India time', () => {
    // 20:00 UTC on 1 Jan is already 2 Jan in India.
    expect(todayIst(Date.UTC(2026, 0, 1, 20, 0))).toBe('2026-01-02');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });
});
