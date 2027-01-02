'use client';

import { STICKY_BAR } from '@/components/ui/stickyBar';
import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from '@/i18n/client';
import { useVertical } from '@/lib/verticalClient';
import { May } from '@/lib/adminTierClient';
import { keep, PICKED_RECIPIENTS } from '@/lib/keptInTab';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { sendRequest } from '@/lib/sendRequest';
import { useSave } from '@/lib/useSave';
import { DURATION_PRESETS_MONTHS, monthsLabel } from '@/lib/relationSchedule';

/** A programme runs longer or is over: every pairing ticked gets its new end, or is completed, in one step. */
export function ExtendPairsBar({ ids, selected, onSelect, onDone, rest }: { ids: string[]; selected: string[]; onSelect: (ids: string[]) => void; onDone: () => void; rest?: ReactNode }) {
  const t = useT();
  const b = t.relationSchedule.bulk;
  const router = useRouter();
  const isMarketing = useVertical() === 'MARKETING';
  const save = useSave();
  const toast = useToast();
  const [by, setBy] = useState('');
  const [until, setUntil] = useState('');
  const [busy, setBusy] = useState(false);
  const [completing, setCompleting] = useState(false);
  const confirm = useConfirm();
  const [tomorrow] = useState(() => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));
  const allSelected = ids.length > 0 && ids.every((id) => selected.includes(id));

  const apply = async () => {
    setBusy(true);
    const res = await save('/api/admin/mentorship/extend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: selected, ...(by === 'day' ? { until } : by ? { months: Number(by) } : {}) }),
    });
    setBusy(false);
    if (!res.ok) return;
    const { extended, skipped } = (await res.json()) as { extended: number; skipped: number };
    const said = [extended > 0 || skipped === 0 ? b.done.replace('{n}', String(extended)) : '', skipped > 0 ? b.skipped.replace('{n}', String(skipped)) : ''];
    toast(said.filter(Boolean).join(' · '), extended > 0 ? 'success' : 'error');
    onSelect([]);
    onDone();
  };

  // One call per pair: the lifecycle route is the one writer of an end.
  const complete = async () => {
    if (!(await confirm({ message: b.completeConfirm.replace('{n}', String(selected.length)), confirmLabel: b.complete }))) return;
    setCompleting(true);
    let done = 0;
    for (const id of selected) {
      const res = await sendRequest(`/api/mentorship/${id}/lifecycle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: 'COMPLETED', reasonCode: 'programme_ended', cancelMeetings: true }),
      });
      if (res.ok) done += 1;
    }
    setCompleting(false);
    const left = selected.length - done;
    toast([done > 0 ? b.completed.replace('{n}', String(done)) : '', left > 0 ? b.notCompleted.replace('{n}', String(left)) : ''].filter(Boolean).join(' · '), left === 0 ? 'success' : 'error');
    onSelect([]);
    onDone();
  };

  return (
    <div className={`mb-4 flex flex-wrap items-center gap-3 text-sm ${selected.length > 0 ? STICKY_BAR : ''}`} data-testid="extend-bar">
      <label className="flex min-h-11 items-center gap-2 text-gray-600 dark:text-gray-300">
        <input type="checkbox" checked={allSelected} onChange={() => onSelect(allSelected ? [] : ids)} data-testid="extend-select-all" />
        {b.selectAll}
      </label>
      {rest}
      {selected.length > 0 && (
        <>
          <span className="text-gray-600 dark:text-gray-300">{b.selected.replace('{n}', String(selected.length))}</span>
          <select
            aria-label={b.howLong}
            data-testid="extend-by"
            value={by}
            onChange={(e) => setBy(e.target.value)}
            className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm"
          >
            <option value="">{b.howLong}: {b.ownLength}</option>
            {DURATION_PRESETS_MONTHS.map((n) => <option key={n} value={n}>{monthsLabel(t.relationSchedule, n)}</option>)}
            <option value="day">{b.toDay}</option>
          </select>
          {by === 'day' && (
            <input
              type="date"
              aria-label={b.newEnd}
              data-testid="extend-until"
              min={tomorrow}
              value={until}
              onChange={(e) => setUntil(e.target.value)}
              className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm"
            />
          )}
          <Button size="sm" loading={busy} disabled={(by === 'day' && !until) || completing} onClick={() => void apply()} data-testid="extend-apply">{b.apply}</Button>
          <Button size="sm" variant="outline" disabled={busy} loading={completing} onClick={() => void complete()} data-testid="extend-complete">{b.complete}</Button>
          {!isMarketing && (
            <May permission="mail.write" wholeOrg>
              <Button size="sm" variant="outline" disabled={busy || completing} onClick={() => { keep(PICKED_RECIPIENTS, selected); router.push('/admin/email?picked=1'); }} data-testid="extend-email">{b.email}</Button>
            </May>
          )}
        </>
      )}
    </div>
  );
}
