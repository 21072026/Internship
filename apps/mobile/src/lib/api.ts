import { restoreSession } from './authClient';
import { requestJson } from './http';
import { deviceLocale } from './i18n';

// JSON calls to the signed-in product's /api/* (#2775). Same cookie jar as the
// sign-in, so these are the web app's own endpoints, behind its own auth — the
// app adds no API surface of its own.

export { HttpError, SessionLostError } from './http';

function call<T>(origin: string, path: string, init?: RequestInit): Promise<T> {
  return requestJson<T>(
    `${origin}${path}`,
    {
      ...init,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        // The server renders text in the account's chosen language first and
        // falls back to this (src/i18n/server.ts getLocale).
        'Accept-Language': deviceLocale(),
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    },
    () => restoreSession(origin),
  );
}

export function apiGet<T>(origin: string, path: string): Promise<T> {
  return call<T>(origin, path);
}

export function apiPost<T>(origin: string, path: string, body: unknown): Promise<T> {
  return call<T>(origin, path, { method: 'POST', body: JSON.stringify(body) });
}

export function apiPatch<T>(origin: string, path: string, body: unknown): Promise<T> {
  return call<T>(origin, path, { method: 'PATCH', body: JSON.stringify(body) });
}
