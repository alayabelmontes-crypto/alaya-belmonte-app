import { TestBed } from '@angular/core/testing';
import { TokenStorage } from './token-storage';

describe('TokenStorage (web)', () => {
  let storage: TokenStorage;

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    storage = TestBed.inject(TokenStorage);
    storage.isNative = () => false;
  });

  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('keeps the token in sessionStorage and NEVER in localStorage', async () => {
    await storage.set('tok.en');
    expect(await storage.get()).toBe('tok.en');
    expect(sessionStorage.length).toBe(1);
    expect(localStorage.length).toBe(0);
  });

  it('clears the token', async () => {
    await storage.set('tok.en');
    await storage.clear();
    expect(await storage.get()).toBeNull();
  });
});
