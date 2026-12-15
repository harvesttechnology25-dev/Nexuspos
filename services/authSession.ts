/**
 * In-memory Bearer session token manager.
 * Tokens are kept strictly in JavaScript memory (never localStorage or sessionStorage).
 */

let inMemorySessionToken: string | null = null;

export function setSessionToken(token: string | null | undefined): void {
  inMemorySessionToken = token && typeof token === 'string' && token.trim() ? token.trim() : null;
}

export function getSessionToken(): string | null {
  return inMemorySessionToken;
}

export function getAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  if (inMemorySessionToken) {
    headers['Authorization'] = `Bearer ${inMemorySessionToken}`;
  }
  return headers;
}

export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const existingHeaders = init.headers instanceof Headers
    ? Object.fromEntries(init.headers.entries())
    : Array.isArray(init.headers)
      ? Object.fromEntries(init.headers)
      : (init.headers as Record<string, string> | undefined) || {};

  return fetch(input, {
    ...init,
    credentials: init.credentials || 'include',
    headers: getAuthHeaders({
      'X-Requested-With': 'XMLHttpRequest',
      ...existingHeaders,
    }),
  });
}
