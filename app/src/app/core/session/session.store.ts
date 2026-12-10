import { Injectable, computed, inject, signal } from '@angular/core';
import { SessionUser } from '../models/session-user';
import { TokenStorage } from './token-storage';

/** The signed-in user and session token, in memory (token also in TokenStorage). */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly storage = inject(TokenStorage);
  private readonly current = signal<SessionUser | null>(null);
  private readonly tokenValue = signal<string | null>(null);

  readonly user = this.current.asReadonly();
  readonly token = this.tokenValue.asReadonly();
  readonly role = computed(() => this.current()?.role ?? null);
  readonly realRole = computed(() => this.current()?.realRole ?? null);
  readonly isSignedIn = computed(() => this.current() !== null);
  readonly isApproved = computed(() => this.current()?.status === 'approved');

  /** Sets user and token after sign-in (or a token refresh). */
  async start(token: string, user: SessionUser): Promise<void> {
    this.tokenValue.set(token);
    this.current.set(user);
    await this.storage.set(token);
    await this.storage.setUser(JSON.stringify(user));
  }

  /** Restores only the token (the user is loaded with `me` afterwards). */
  useStoredToken(token: string): void {
    this.tokenValue.set(token);
  }

  setUser(user: SessionUser): void {
    this.current.set(user);
    void this.storage.setUser(JSON.stringify(user));
  }

  /** The user saved at the last sign-in on this device (shown until the server answers). */
  async storedUser(): Promise<SessionUser | null> {
    try {
      const json = await this.storage.getUser();
      const user = json ? (JSON.parse(json) as SessionUser) : null;
      return user && typeof user.id === 'string' && typeof user.role === 'string' ? user : null;
    } catch {
      return null;
    }
  }

  async clear(): Promise<void> {
    this.current.set(null);
    this.tokenValue.set(null);
    await this.storage.clear();
  }
}
