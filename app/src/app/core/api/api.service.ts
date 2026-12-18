import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';

import { environment } from '../../../environments/environment';
import { SessionStore } from '../session/session.store';

/** An error answer from the API, or a network failure (code 0). */
export class ApiRequestError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

/**
 * Read-only actions whose last answer is remembered (in memory, for this
 * sign-in only), so a screen opened again shows at once while it refreshes.
 */
const REMEMBERED = new Set([
  'homeSummary',
  'listApplications',
  'myApplications',
  'getApplication',
  'duesOverview',
  'duesInbox',
  'duesFlat',
  'duesPayment',
  'dashboard',
  'supervisorList',
]);

/** Calls that change nothing on the server; any other successful call forgets the remembered answers. */
const CHANGES_NOTHING = new Set([
  ...REMEMBERED,
  'me',
  'ping',
  'getFileToken',
  'downloadFile',
  'uploadFile',
  'uploadDuesProof',
  'uploadDuesOfficeFile',
  'verifyDocument',
  'verifyPermit',
]);

function memoryKey(action: string, data?: object): string {
  return action + '|' + JSON.stringify(data ?? {});
}

interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: { code: number; message: string };
}

/**
 * Talks to the Apps Script web app. Every call is a POST with
 * Content-Type text/plain (a "simple" request, so no CORS preflight) and the
 * body {action, token, data}. Apps Script always answers HTTP 200; the real
 * result is in the JSON.
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);

  /** Overridable in tests. */
  fetchImpl: typeof fetch = (...args) => fetch(...args);

  /** Last answers of read-only actions, for the session token in `memoryOwner` only. */
  private readonly memory = new Map<string, unknown>();
  private memoryOwner: string | null = null;

  /**
   * The last answer of a read-only action called with the same data in this
   * sign-in, or undefined. Shown at once while the fresh answer loads.
   */
  peek<T>(action: string, data?: object): T | undefined {
    this.checkMemoryOwner();
    return this.memory.get(memoryKey(action, data)) as T | undefined;
  }

  /** Forgets every remembered answer (sign-out, or after a change). */
  forget(): void {
    this.memory.clear();
  }

  private checkMemoryOwner(): void {
    const token = this.session.token();
    if (token !== this.memoryOwner) {
      this.memory.clear();
      this.memoryOwner = token;
    }
  }

  private remember(action: string, data: object | undefined, value: unknown): void {
    this.checkMemoryOwner();
    if (REMEMBERED.has(action)) {
      this.memory.set(memoryKey(action, data), value);
    } else if (!CHANGES_NOTHING.has(action)) {
      // Something changed on the server: nothing remembered may be shown as current.
      this.memory.clear();
    }
  }

  async call<T>(action: string, data?: object): Promise<T> {
    if (!environment.apiUrl) {
      throw new ApiRequestError(503, 'The app is not connected to the server yet.');
    }
    const body: Record<string, unknown> = { action };
    const token = this.session.token();
    if (token) {
      body['token'] = token;
    }
    if (data !== undefined) {
      body['data'] = data;
    }

    let response: Response;
    try {
      response = await this.fetchImpl(environment.apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body),
        redirect: 'follow',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      });
    } catch {
      throw new ApiRequestError(0, 'No internet connection. Please try again.');
    }

    let envelope: ApiEnvelope<T>;
    try {
      envelope = (await response.json()) as ApiEnvelope<T>;
    } catch {
      throw new ApiRequestError(500, 'The server sent an unexpected answer. Please try again.');
    }

    if (envelope.ok) {
      this.remember(action, data, envelope.data);
      return envelope.data as T;
    }
    if (!CHANGES_NOTHING.has(action)) {
      // A failed change may still have been partly saved.
      this.memory.clear();
    }
    const code = envelope.error?.code ?? 500;
    const message = envelope.error?.message ?? 'Something went wrong. Please try again.';
    if (code === 401 && action !== 'login') {
      await this.session.clear();
      await this.router.navigateByUrl('/login');
    }
    throw new ApiRequestError(code, message);
  }
}
