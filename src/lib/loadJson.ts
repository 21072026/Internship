import { sendRequest } from '@/lib/sendRequest';

/**
 * A panel's read, with the three answers a screen has to tell apart (#4198):
 *
 *  - `ok`     — the data;
 *  - `closed` — this reader has no such record (401/403/404): nothing to show,
 *               and nothing a retry would change;
 *  - `failed` — the server or the connection gave no answer. The caller shows
 *               `<LoadErrorLine>`, never its "nothing here yet" text.
 */
export type LoadResult<T> = { state: 'ok'; data: T } | { state: 'closed' } | { state: 'failed' };

/** What a panel keeps about its own read; the empty text belongs to `ready` only. */
export type LoadState = 'loading' | 'ready' | 'failed';

export async function loadJson<T>(input: string, init?: RequestInit): Promise<LoadResult<T>> {
  const res = await sendRequest(input, init);
  if (res.status === 401 || res.status === 403 || res.status === 404) return { state: 'closed' };
  if (!res.ok) return { state: 'failed' };
  try {
    return { state: 'ok', data: (await res.json()) as T };
  } catch {
    return { state: 'failed' };
  }
}
