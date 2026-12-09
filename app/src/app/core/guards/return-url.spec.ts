import { isSafeReturnUrl, rememberReturnUrl, takeReturnUrl } from './return-url';

describe('return url', () => {
  beforeEach(() => sessionStorage.clear());

  it('accepts only in-app paths', () => {
    expect(isSafeReturnUrl('/applications/AB-00001')).toBeTrue();
    expect(isSafeReturnUrl('/applications/AB-00001/receipt')).toBeTrue();
    expect(isSafeReturnUrl('/scan?code=ABP1.AB-00001.x_y-z')).toBeTrue();
    expect(isSafeReturnUrl('//evil.example')).toBeFalse();
    expect(isSafeReturnUrl('/\\evil.example')).toBeFalse();
    expect(isSafeReturnUrl('https://evil.example')).toBeFalse();
    expect(isSafeReturnUrl('/login')).toBeFalse();
    expect(isSafeReturnUrl('/')).toBeFalse();
    expect(isSafeReturnUrl(null)).toBeFalse();
  });

  it('returns the remembered page once', () => {
    rememberReturnUrl('/applications/AB-00001');
    expect(takeReturnUrl()).toBe('/applications/AB-00001');
    expect(takeReturnUrl()).toBe('/home');
    rememberReturnUrl('//evil.example');
    expect(takeReturnUrl()).toBe('/home');
  });
});
