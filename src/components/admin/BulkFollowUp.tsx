'use client';

import { useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { FollowUpFields, type FollowUpValue } from '@/components/FollowUpFields';
import { localDayFromToday } from '@/lib/localDay';
import { useT } from '@/i18n/client';

/** What the dialog asks the caller to write; true once it is written. */
export type PlanFollowUp = (step: { dueOn: string; dueAt: string | null; note: string | null }) => Promise<boolean>;

// The candidates list's "one follow-up day for everybody ticked". The write is
// POST /api/admin/candidates/bulk (`followUp`), like the other buttons of the bar.
export function BulkFollowUp({ count, busy, onPlan }: { count: number; busy: boolean; onPlan: PlanFollowUp }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" disabled={busy} data-testid="bulk-follow-up" onClick={() => setOpen(true)}>
        <CalendarClock className="h-4 w-4" aria-hidden="true" />
        {t.candidates.bulkFollowUp}
      </Button>
      {open && <FollowUpDialog count={count} busy={busy} onPlan={onPlan} onClose={() => setOpen(false)} />}
    </>
  );
}

function FollowUpDialog({ count, busy, onPlan, onClose }: { count: number; busy: boolean; onPlan: PlanFollowUp; onClose: () => void }) {
  const t = useT();
  const close = () => {
    if (!busy) onClose();
  };
  const ref = useModalFocus<HTMLDivElement>(true, close);
  const [step, setStep] = useState<FollowUpValue>({ date: localDayFromToday(1), time: '', note: '' });
  const submit = async () => {
    if (await onPlan({ dueOn: step.date, dueAt: step.time || null, note: step.note.trim() || null })) onClose();
  };
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-4" onClick={close}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-follow-up-title"
        data-testid="bulk-follow-up-dialog"
        tabIndex={-1}
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-lg bg-white p-5 shadow-xl dark:bg-gray-800"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="bulk-follow-up-title" className="text-base font-semibold text-gray-900 dark:text-gray-100">
          {t.candidates.bulkFollowUpTitle.replace('{n}', String(count))}
        </h2>
        <p className="mb-4 mt-1 text-sm text-gray-500 dark:text-gray-400">{t.candidates.bulkFollowUpHint}</p>
        <FollowUpFields
          value={step}
          onChange={(v) => setStep({ ...v, time: v.date ? v.time : '' })}
          idPrefix="bulk-follow-up"
          testIdPrefix="bulk-follow-up"
          quickDates
          disabled={busy}
          notePlaceholder={t.candidates.bulkFollowUpKeeps}
        />
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={close}>{t.common.cancel}</Button>
          <Button type="button" loading={busy} disabled={!step.date || busy} onClick={submit} data-testid="bulk-follow-up-confirm">
            {t.followUp.save}
          </Button>
        </div>
      </div>
    </div>
  );
}
