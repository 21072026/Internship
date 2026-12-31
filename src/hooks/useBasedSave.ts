'use client';

import { useCallback } from 'react';
import { useT } from '@/i18n/client';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { sendRequest } from '@/lib/sendRequest';

/**
 * Saves a whole document that was read before (#4914): `base` is the version the
 * GET handed out (src/lib/contentVersion.ts). When somebody else saved in
 * between, the person decides; the typed text stays in the editor either way.
 *
 * Answers null when they chose not to replace the other version.
 */
export function useBasedSave() {
  const t = useT();
  const confirm = useConfirm();
  return useCallback(
    async (url: string, body: Record<string, unknown>, base: string | undefined): Promise<Response | null> => {
      const put = (content: Record<string, unknown>) =>
        sendRequest(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(content) });
      const res = await put({ ...body, base });
      if (res.status !== 409) return res;
      const refused = (await res.clone().json().catch(() => null)) as { code?: string } | null;
      if (refused?.code !== 'edited_meanwhile') return res;
      const replace = await confirm({ message: t.common.editedMeanwhile, confirmLabel: t.common.editedMeanwhileAction, danger: true });
      return replace ? put(body) : null;
    },
    [confirm, t],
  );
}
