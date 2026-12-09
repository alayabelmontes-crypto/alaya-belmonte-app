import { DestroyRef, Injectable, inject, signal } from '@angular/core';

/**
 * Desktop layout (sidebar + split pane) is used only on wide screens with a
 * precise pointer (mouse / trackpad). Phones and ALL tablets keep the mobile
 * layout with bottom tabs, even in landscape.
 */
export const DESKTOP_MEDIA_QUERY = '(min-width: 1200px) and (pointer: fine)';

@Injectable({ providedIn: 'root' })
export class LayoutService {
  private readonly query: MediaQueryList | null =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(DESKTOP_MEDIA_QUERY)
      : null;

  private readonly desktop = signal<boolean>(this.query?.matches ?? false);

  /** True when the desktop (split pane) layout should be shown. */
  readonly isDesktop = this.desktop.asReadonly();

  constructor() {
    if (!this.query) {
      return;
    }
    const listener = (event: MediaQueryListEvent) => this.desktop.set(event.matches);
    this.query.addEventListener('change', listener);
    inject(DestroyRef).onDestroy(() => this.query?.removeEventListener('change', listener));
  }
}
