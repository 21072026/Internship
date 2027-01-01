'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { useT } from '@/i18n/client';
import { TEXT_LIMITS } from '@/lib/textLimits';

export interface BenchDetails {
  reason?: string;
  reEngageAt?: string;
}

/** Why somebody goes on the bench and when to write to them again. Both may stay empty. */
export function BenchDialog({ who, dated, onClose, onBench }: { who: string; dated: boolean; onClose: () => void; onBench: (details: BenchDetails) => Promise<boolean> }) {
  const t = useT();
  const dialogRef = useModalFocus<HTMLDivElement>(true, onClose);
  const [reason, setReason] = useState('');
  const [day, setDay] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    const done = await onBench({ ...(reason.trim() ? { reason: reason.trim() } : {}), ...(day ? { reEngageAt: day } : {}) });
    setSaving(false);
    // Refused: the dialog stays open with what was typed.
    if (done) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="bench-dialog-title" tabIndex={-1} className="max-h-full w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 dark:bg-gray-900" data-testid="bench-dialog">
        <h2 id="bench-dialog-title" className="mb-1 text-lg font-bold text-gray-900 dark:text-gray-100">{t.bench.benchOne}</h2>
        <p className="mb-2 break-words text-sm font-medium text-gray-700 dark:text-gray-200">{who}</p>
        <p className="mb-4 text-sm text-gray-500">{t.bench.explain}</p>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Input id="bench-reason" label={t.bench.reason} hint={t.bench.reasonHint} maxLength={TEXT_LIMITS.benchReason} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="bench-reason" />
          {dated && <Input id="bench-date" type="date" label={t.bench.writeAgain} hint={t.bench.writeAgainHint} value={day} onChange={(e) => setDay(e.target.value)} data-testid="bench-date" />}
          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose}>{t.common.cancel}</Button>
            <Button type="submit" loading={saving} data-testid="bench-confirm">{t.bench.benchOne}</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
