import { restoreSession } from './authClient';
import { FILE_TIMEOUT_MS, requestJson, requestRenewing } from './http';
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

/** A multipart body (attachments.ts multipart()). */
export function apiUpload<T>(origin: string, path: string, body: Uint8Array<ArrayBuffer>, contentType: string): Promise<T> {
  return requestJson<T>(
    `${origin}${path}`,
    { method: 'POST', body, credentials: 'include', headers: { Accept: 'application/json', 'Accept-Language': deviceLocale(), 'Content-Type': contentType } },
    () => restoreSession(origin),
    FILE_TIMEOUT_MS,
  );
}

export async function apiDownload(origin: string, path: string): Promise<{ bytes: Uint8Array; contentType: string; disposition: string | null }> {
  const res = await requestRenewing(`${origin}${path}`, { credentials: 'include' }, () => restoreSession(origin), FILE_TIMEOUT_MS);
  return {
    bytes: new Uint8Array(await res.arrayBuffer()),
    contentType: (res.headers.get('content-type') ?? '').split(';')[0].trim(),
    disposition: res.headers.get('content-disposition'),
  };
}
