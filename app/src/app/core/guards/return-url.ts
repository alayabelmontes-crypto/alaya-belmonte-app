/**
 * Remembers the page someone opened before signing in (for example a link in
 * an email), so they land on it afterwards. Only in-app paths are accepted.
 */
const KEY = 'ab.returnUrl';

export function isSafeReturnUrl(url: string | null | undefined): url is string {
  return !!url && /^\/(?![/\\])[A-Za-z0-9\-._~/?=&%+]*$/.test(url) && !/^\/(login|pending)\b/.test(url) && url !== '/';
}

export function rememberReturnUrl(url: string, storage: Storage = sessionStorage): void {
  try {
    if (isSafeReturnUrl(url)) storage.setItem(KEY, url);
  } catch {
    // Storage blocked: the user simply lands on Home.
  }
}

/** Returns the remembered page once (and forgets it), or the fallback. */
export function takeReturnUrl(fallback = '/home', storage: Storage = sessionStorage): string {
  try {
    const url = storage.getItem(KEY);
    storage.removeItem(KEY);
    return isSafeReturnUrl(url) ? url : fallback;
  } catch {
    return fallback;
  }
}
