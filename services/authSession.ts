/**
 * In-memory Bearer session token manager.
 * Tokens are kept strictly in JavaScript memory (never localStorage or sessionStorage).
 */

let inMemorySessionToken: string | null = null;
let inFlightSessionRefresh: Promise<string | null> | null = null;

export function setSessionToken(token: string | null | undefined): void {
  inMemorySessionToken = token && typeof token === 'string' && token.trim() ? token.trim() : null;
}

export function getSessionToken(): string | null {
  return inMemorySessionToken;
}

export async function refreshSessionToken(): Promise<string | null> {
  if (inFlightSessionRefresh) return inFlightSessionRefresh;
  inFlightSessionRefresh = (async () => {
    try {
      const res = await fetch('/api/auth/session', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      if (data?.authenticated && typeof data.token === 'string' && data.token.trim()) {
        const fresh = data.token.trim();
        inMemorySessionToken = fresh;
        return fresh;
      }
      return null;
    } catch {
      return null;
    } finally {
      inFlightSessionRefresh = null;
    }
  })();
  return inFlightSessionRefresh;
}

export function getAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  if (inMemorySessionToken) {
    headers['Authorization'] = `Bearer ${inMemorySessionToken}`;
  }
  return headers;
}

function isAuthEndpointUrl(input: RequestInfo | URL): boolean {
  const raw = typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.pathname
      : input.url;
  return raw.includes('/api/auth/');
}

export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const existingHeaders = init.headers instanceof Headers
    ? Object.fromEntries(init.headers.entries())
    : Array.isArray(init.headers)
      ? Object.fromEntries(init.headers)
      : (init.headers as Record<string, string> | undefined) || {};

  const tokenBeforeRequest = inMemorySessionToken;

  const response = await fetch(input, {
    ...init,
    credentials: init.credentials || 'include',
    headers: getAuthHeaders({
      'X-Requested-With': 'XMLHttpRequest',
      ...existingHeaders,
    }),
  });

  if (
    response.status === 401 &&
    !init.signal?.aborted &&
    !isAuthEndpointUrl(input) &&
    !(typeof ReadableStream !== 'undefined' && init.body instanceof ReadableStream)
  ) {
    const refreshed = await refreshSessionToken();
    if (refreshed && (!tokenBeforeRequest || refreshed !== tokenBeforeRequest)) {
      return fetch(input, {
        ...init,
        credentials: init.credentials || 'include',
        headers: getAuthHeaders({
          'X-Requested-With': 'XMLHttpRequest',
          ...existingHeaders,
        }),
      });
    }
  }

  return response;
}

