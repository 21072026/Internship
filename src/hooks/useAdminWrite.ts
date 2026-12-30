'use client';

import { useCallback } from 'react';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/i18n/client';
import { adminFailure } from '@/lib/adminFailure';
import { sendRequest } from '@/lib/sendRequest';

/**
 * `fetch()` for a one-click write on an administration screen (a switch, a
 * delete, an "acknowledge"): when the server refuses or the connection drops, a
 * toast says why. The caller only decides what a success does (`if (res.ok)`).
 *
 * A form keeps its own error line next to the fields and does not need this.
 */
export function useAdminWrite() {
  const t = useT();
  const toast = useToast();
  return useCallback(
    async (input: string, init: RequestInit): Promise<Response> => {
      const res = await sendRequest(input, init);
      if (!res.ok) toast(adminFailure(res, await res.clone().json().catch(() => ({})), t), 'error');
      return res;
    },
    [t, toast],
  );
}
