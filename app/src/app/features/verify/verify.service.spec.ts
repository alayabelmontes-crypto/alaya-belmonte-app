import { typedRef } from './verify.service';

describe('typedRef', () => {
  it('turns typed numbers into application or receipt numbers', () => {
    expect(typedRef('12')).toBe('AB-00012');
    expect(typedRef(' ab-12 ')).toBe('AB-00012');
    expect(typedRef('md 34')).toBe('MD-00034');
    expect(typedRef('MD-00034')).toBe('MD-00034');
    expect(typedRef('ABV1.AB-00012.x')).toBe('ABV1.AB-00012.x');
  });
});
