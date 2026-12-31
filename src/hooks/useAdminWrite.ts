'use client';

import { useCallback } from 'react';
import { useToast } from '@/components/ui/Toast';
import { useRefusal } from '@/hooks/useRefusal';
import { sendRequest } from '@/lib/sendRequest';

/**
 * `fetch()` for a one-click write on an administration screen (a switch, a
 * delete, an "acknowledge"): when the server refuses or the connection drops, a
 * toast says why. The caller only decides what a success does (`if (res.ok)`).
 *
 * A form keeps its own error line next to the fields and does not need this.
 */
export function useAdminWrite() {
  const refusal = useRefusal();
  const toast = useToast();
  return useCallback(
    async (input: string, init: RequestInit): Promise<Response> => {
      const res = await sendRequest(input, init);
      if (!res.ok) toast(await refusal(res), 'error');
      return res;
    },
    [refusal, toast],
  );
}
