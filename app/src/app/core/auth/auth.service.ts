import { Injectable, inject } from '@angular/core';

import { ApiRequestError, ApiService } from '../api/api.service';
import { AdminUser, SessionUser } from '../models/session-user';
import { Role, UserStatus } from '../models/role';
import { SessionStore } from '../session/session.store';
import { TokenStorage } from '../session/token-storage';

interface SessionResponse {
  token: string;
  expiresAt: string;
  user: SessionUser;
}

/** Sign-in, sign-out and account actions. */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionStore);
  private readonly storage = inject(TokenStorage);

  /**
   * On app start: if a token was stored, open the app at once with the user
   * saved at sign-in, and check with the server in the background (an ended
   * session then goes back to sign-in). The server checks every call anyway.
   * Without a saved user, waits for the server. Never throws.
   */
  async restore(): Promise<void> {
    const token = await this.storage.get();
    if (!token) {
      return;
    }
    this.session.useStoredToken(token);
    const saved = await this.session.storedUser();
    if (saved) {
      this.session.setUser(saved);
      void this.loadMe();
      return;
    }
    await this.loadMe();
  }

  private async loadMe(): Promise<void> {
    try {
      this.session.setUser(await this.api.call<SessionUser>('me'));
    } catch (err) {
      // Offline at start-up: keep the token so the next call can try again.
      if (!(err instanceof ApiRequestError) || err.code !== 0) {
        await this.session.clear();
      }
    }
  }

  async loginWithGoogle(idToken: string): Promise<SessionUser> {
    const res = await this.api.call<SessionResponse>('login', { idToken });
    await this.session.start(res.token, res.user);
    return res.user;
  }

  async refreshMe(): Promise<SessionUser> {
    const user = await this.api.call<SessionUser>('me');
    this.session.setUser(user);
    return user;
  }

  async logout(): Promise<void> {
    try {
      if (this.session.token()) {
        await this.api.call('logout');
      }
    } catch {
      // Even if the server cannot be reached, forget the session on this device.
    } finally {
      await this.session.clear();
    }
  }

  async registerProfile(profile: { name: string; mobile: string; flatNo: string; occupancy?: 'Owner' | 'Tenant' }): Promise<SessionUser> {
    const user = await this.api.call<SessionUser>('registerProfile', profile);
    this.session.setUser(user);
    return user;
  }

  /** Chairman / secretary: act for the committee or as a resident of their own flat. */
  async switchMode(mode: 'committee' | 'resident'): Promise<SessionUser> {
    const res = await this.api.call<SessionResponse>('switchMode', { mode });
    await this.session.start(res.token, res.user);
    return res.user;
  }

  /** Admins only: act as another role. Pass 'admin' to go back. */
  async switchTestRole(role: Role): Promise<SessionUser> {
    const res = await this.api.call<SessionResponse>('switchTestRole', { role });
    await this.session.start(res.token, res.user);
    return res.user;
  }
}

/** Admin user-management calls. */
@Injectable({ providedIn: 'root' })
export class AdminUsersService {
  private readonly api = inject(ApiService);

  async list(status?: UserStatus): Promise<AdminUser[]> {
    const res = await this.api.call<{ users: AdminUser[] }>('adminListUsers', status ? { status } : {});
    return res.users;
  }

  async update(change: {
    userId: string;
    status?: UserStatus;
    role?: Role;
    flatNo?: string;
    occupancy?: 'Owner' | 'Tenant';
    forceLogout?: boolean;
  }): Promise<AdminUser> {
    return (await this.api.call<{ user: AdminUser }>('adminSetUser', change)).user;
  }

  async add(user: { email: string; role: Role; name?: string; flatNo?: string }): Promise<AdminUser> {
    return (await this.api.call<{ user: AdminUser }>('adminAddUser', user)).user;
  }

  async transferAdmin(email: string, removeMe: boolean): Promise<{ user: AdminUser; removedSelf: boolean }> {
    return this.api.call('adminTransferAdmin', { email, removeMe });
  }
}
