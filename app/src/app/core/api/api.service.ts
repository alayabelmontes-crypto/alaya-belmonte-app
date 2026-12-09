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
      return envelope.data as T;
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
