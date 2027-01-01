'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/i18n/client';
import { May } from '@/lib/adminTierClient';
import { DISPOSITION_CODES, LEFT_OPEN_STAGES, type DispositionCode } from '@/lib/applications';
import { loadJson } from '@/lib/loadJson';
import { sendRequest } from '@/lib/sendRequest';

export type LeftOpen = { applications: number; offers: number; interviews: number };
type Role = { id: string; title: string; status: string };
type Board = { columns?: Record<string, { items: { id: string }[] }> };

/** What POST /api/applications/bulk-stage takes at once. */
const CHUNK = 50;

// A role that was filled or cancelled leaves its other applicants where they
// were. This says who is still waiting and closes them with one reason, through
// the ordinary bulk stage route. An application with an offer out is never
// closed here: the offer is answered or withdrawn first.
export function ClosedRoleNotice({ role, leftOpen, onDone }: { role: Role; leftOpen: LeftOpen; onDone: () => Promise<void> }) {
  const t = useT();
  const text = t.requisitionDetail.leftOpen;
  const confirm = useConfirm();
  const toast = useToast();
  const [reason, setReason] = useState<DispositionCode>(role.status === 'FILLED' ? 'ROLE_FILLED' : 'OTHER');
  const [busy, setBusy] = useState(false);

  const closeAll = async () => {
    const n = leftOpen.applications;
    if (!(await confirm({ message: text.confirm.replace('{title}', role.title).replace('{n}', String(n)), confirmLabel: text.close, danger: true }))) return;
    setBusy(true);
    let closed = 0;
    // The board hands out a page per stage, so read it again until it is empty.
    for (;;) {
      const board = await loadJson<Board>(`/api/company/requisitions/${role.id}/applications?pageSize=${CHUNK}`);
      if (board.state !== 'ok') break;
      const ids = LEFT_OPEN_STAGES.flatMap((s) => board.data.columns?.[s]?.items ?? []).map((a) => a.id).slice(0, CHUNK);
      if (ids.length === 0) break;
      const res = await sendRequest('/api/applications/bulk-stage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, toStage: 'REJECTED', dispositionCode: reason }),
      });
      const moved = res.ok ? ((await res.json()) as { moved: string[] }).moved.length : 0;
      if (moved === 0) break;
      closed += moved;
    }
    setBusy(false);
    const left = Math.max(0, n - closed);
    if (closed === 0) toast(text.failed, 'error');
    else if (left > 0) toast(text.partial.replace('{n}', String(closed)).replace('{left}', String(left)), 'error');
    else toast(text.done.replace('{n}', String(closed)), 'success');
    await onDone();
  };

  if (leftOpen.applications + leftOpen.offers + leftOpen.interviews === 0) return null;
  const link = 'font-medium text-blue-700 underline dark:text-blue-300';
  return (
    <section className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/30" data-testid="closed-role-notice">
      <h2 className="text-sm font-semibold text-amber-900 dark:text-amber-200">{text.title}</h2>
      <ul className="space-y-1 text-sm text-gray-800 dark:text-gray-200">
        {leftOpen.applications > 0 && <li data-testid="closed-role-applications">{text.applications.replace('{n}', String(leftOpen.applications))}</li>}
        {leftOpen.offers > 0 && <li data-testid="closed-role-offers">{text.offers.replace('{n}', String(leftOpen.offers))} <Link href="/admin/offers?status=SENT" className={link}>{text.offersLink}</Link></li>}
        {leftOpen.interviews > 0 && <li data-testid="closed-role-interviews">{text.interviews.replace('{n}', String(leftOpen.interviews))} <Link href={`/admin/interview-requests?search=${encodeURIComponent(role.title)}`} className={link}>{text.interviewsLink}</Link></li>}
      </ul>
      {leftOpen.applications > 0 && (
        <May permission="company.write">
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-56 max-w-full">
              <Select label={text.reason} value={reason} onChange={(e) => setReason(e.target.value as DispositionCode)} options={DISPOSITION_CODES.map((code) => ({ value: code, label: t.dispositionCodes[code] }))} data-testid="closed-role-reason" />
            </div>
            <Button size="sm" loading={busy} onClick={() => void closeAll()} data-testid="closed-role-close">{text.close}</Button>
          </div>
        </May>
      )}
    </section>
  );
}
