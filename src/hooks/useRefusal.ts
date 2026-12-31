'use client';

import { useCallback } from 'react';
import { useT } from '@/i18n/client';
import { adminFailure } from '@/lib/adminFailure';

/**
 * Why the server refused, in the reader's language: `adminFailure()` for a
 * response whose body nobody has read yet. `fallback` is the screen's own
 * sentence for a failure nobody has a reason for (a 500).
 *
 *     const res = await sendRequest(url, init);
 *     if (!res.ok) return setError(await refusal(res, s.saveFailed));
 */
export function useRefusal() {
  const t = useT();
  return useCallback(
    async (res: Response, fallback?: string): Promise<string> => adminFailure(res, await res.clone().json().catch(() => ({})), t, { fallback }),
    [t],
  );
}
