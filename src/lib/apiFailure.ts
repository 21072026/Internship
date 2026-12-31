import { apiErrorMessage, type ApiErrorCopy } from '@/lib/apiErrorMessage';

/**
 * The sentence a person reads when a request was refused (#4188).
 *
 * `apiErrorMessage()` words the status; this also reads the machine-readable
 * `code` of the body, which is how a route says something the reader can act on
 * ("the file is too large") without this app ever printing the server's English
 * `error` string. Order: the caller's own `codes`, the shared `apiErrors.codes`,
 * then the status.
 *
 * Throw the result as a `ShownError` and read it back with `shownMessage()`:
 * any other error reaching the same `catch` (a dropped connection is a
 * `TypeError: Failed to fetch`) carries English text nobody wrote for a reader.
 */
export interface ApiFailureCopy {
  common: ApiErrorCopy & { error: string; fieldErrors?: { email: string } };
  apiErrors: { invalid: string; conflict: string; tooMany: string; codes: Record<string, string> };
}

export function apiFailure(
  res: { status: number },
  body: unknown,
  t: ApiFailureCopy,
  { codes = {}, fallback }: { codes?: Record<string, string>; fallback?: string } = {},
): string {
  const { code, maxMb } = (body && typeof body === 'object' ? body : {}) as { code?: unknown; maxMb?: unknown };
  if (typeof code === 'string') {
    const known = Object.hasOwn(codes, code) ? codes[code] : Object.hasOwn(t.apiErrors.codes, code) ? t.apiErrors.codes[code] : null;
    if (known) return known.replace('{mb}', String(maxMb ?? ''));
  }
  if (res.status === 409) return t.apiErrors.conflict;
  if (res.status === 429) return t.apiErrors.tooMany;
  if (res.status === 400 || res.status === 422) return (onlyEmailRefused(body) && t.common.fieldErrors?.email) || t.apiErrors.invalid;
  return apiErrorMessage(res, t.common, fallback ?? t.common.error);
}

/**
 * What to say when a button behind a mailed link failed: '' when the link itself
 * was refused (400/404), so the page says its own sentence about the link, and the
 * reason (no connection, too many tries, the server) for everything else.
 */
export async function mailedLinkFailure(res: Response, t: ApiFailureCopy): Promise<string> {
  if (res.ok || res.status === 400 || res.status === 404) return '';
  return apiFailure(res, await res.json().catch(() => null), t);
}

/** The route named its refused fields (`z.flattenError()`) and the address is the only one. */
function onlyEmailRefused(body: unknown): boolean {
  const { fieldErrors, formErrors } = ((body as { details?: unknown } | null)?.details ?? {}) as { fieldErrors?: Record<string, unknown>; formErrors?: unknown[] };
  const fields = Object.keys(fieldErrors ?? {});
  return fields.length > 0 && !formErrors?.length && fields.every((name) => /email$/i.test(name));
}

/** An error whose message was written for the person reading it. */
export class ShownError extends Error {}

/** What to show for anything a `catch` caught: our own sentence, or the fallback. */
export function shownMessage(err: unknown, fallback: string): string {
  return err instanceof ShownError ? err.message : fallback;
}
