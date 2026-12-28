'use client';

import { useCallback } from 'react';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/i18n/client';
import { apiFailure } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';

/**
 * A save on a screen that has no error line of its own (#4191): any refusal, or
 * a dropped connection, becomes a toast in the reader's language. It still hands
 * the response back, so the caller keeps its `if (res.ok)` — and must have one:
 * clear the field or drop the row only when the save went through.
 *
 * A form that shows errors next to its fields uses `sendRequest()` instead.
 */
export function useSave(): (input: string, init?: RequestInit) => Promise<Response> {
  const t = useT();
  const toast = useToast();
  return useCallback(
    async (input, init) => {
      const res = await sendRequest(input, init);
      if (!res.ok) {
        const body = await res.clone().json().catch(() => null);
        toast(apiFailure(res, body, t), 'error');
      }
      return res;
    },
    [t, toast],
  );
}
