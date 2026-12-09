import { Injectable, computed, signal } from '@angular/core';
import { SessionUser } from '../models/session-user';

/**
 * Holds the signed-in user in memory. Phase 2 adds the session token,
 * persistence (Capacitor Preferences on Android, sessionStorage on the web,
 * never localStorage) and the API calls.
 */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly current = signal<SessionUser | null>(null);

  readonly user = this.current.asReadonly();
  readonly role = computed(() => this.current()?.role ?? null);
  readonly isSignedIn = computed(() => this.current() !== null);
  readonly isApproved = computed(() => this.current()?.status === 'approved');

  setUser(user: SessionUser): void {
    this.current.set(user);
  }

  clear(): void {
    this.current.set(null);
  }
}
