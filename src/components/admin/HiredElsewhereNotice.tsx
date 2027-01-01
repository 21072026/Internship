'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/i18n/client';
import { May } from '@/lib/adminTierClient';
import { sendRequest } from '@/lib/sendRequest';

/** What POST /api/applications/bulk-stage takes at once. */
const CHUNK = 50;

// Somebody who was hired is still in the running elsewhere. Nobody withdraws
// for them by itself: they may mean to go on. This says so and closes the rest
// in one step, through the ordinary bulk stage route.
export function HiredElsewhereNotice({ applicationIds, onDone }: { applicationIds: string[]; onDone: () => void }) {
  const t = useT();
  const text = t.candidateHiring.hiredElsewhere;
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const n = applicationIds.length;

  const close = async () => {
    if (!(await confirm({ message: text.confirm.replace('{n}', String(n)), confirmLabel: text.close, danger: true }))) return;
    setBusy(true);
    let closed = 0;
    for (let i = 0; i < n; i += CHUNK) {
      const res = await sendRequest('/api/applications/bulk-stage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: applicationIds.slice(i, i + CHUNK), toStage: 'WITHDRAWN' }),
      });
      if (!res.ok) break;
      closed += ((await res.json()) as { moved: string[] }).moved.length;
    }
    setBusy(false);
    if (closed === n) toast(text.done.replace('{n}', String(closed)), 'success');
    else toast(closed === 0 ? text.failed : text.partial.replace('{n}', String(closed)).replace('{left}', String(n - closed)), 'error');
    onDone();
  };

  if (n === 0) return null;
  return (
    <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/30" data-testid="hired-elsewhere-notice">
      <p className="font-medium text-amber-900 dark:text-amber-200">{text.title.replace('{n}', String(n))}</p>
      <May permission="company.write">
        <Button size="sm" loading={busy} onClick={() => void close()} data-testid="hired-elsewhere-close">{text.close}</Button>
      </May>
    </div>
  );
}
