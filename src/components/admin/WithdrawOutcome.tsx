'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { PersonPicker, type PickedPerson } from '@/components/ui/PersonPicker';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/i18n/client';
import { useSave } from '@/lib/useSave';
import { interpolate } from '@/lib/interpolate';
import { May } from '@/lib/adminTierClient';

/** A participant takes their destination answer back (docs/surveys.md § Retention). */
export function WithdrawOutcome({ onDone }: { onDone: () => void }) {
  const t = useT();
  const o = t.outcomes;
  const confirm = useConfirm();
  const toast = useToast();
  const send = useSave();
  const [person, setPerson] = useState<PickedPerson | null>(null);
  const [busy, setBusy] = useState(false);

  const withdraw = async () => {
    if (!person) return;
    const name = person.fullName;
    if (!(await confirm({ message: interpolate(o.withdrawConfirm, { name }), confirmLabel: t.common.delete, danger: true }))) return;
    setBusy(true);
    try {
      const res = await send(`/api/admin/analytics/outcomes?userId=${encodeURIComponent(person.id)}`, { method: 'DELETE' });
      if (!res.ok) return;
      const { deleted } = (await res.json().catch(() => ({}))) as { deleted?: number };
      toast(interpolate(deleted ? o.withdrawDone : o.withdrawNone, { name }), deleted ? 'success' : 'error');
      setPerson(null);
      onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <May permission="content.write">
      <Card className="no-print mt-6" data-testid="outcomes-withdraw">
        <CardHeader><CardTitle>{o.withdrawTitle}</CardTitle></CardHeader>
        <p className="mb-3 text-sm text-gray-600 dark:text-gray-400">{o.withdrawHint}</p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-72">
            <PersonPicker
              label={o.withdrawPerson}
              testId="outcomes-withdraw-person"
              roles={['MENTEE']}
              value={person?.id ?? ''}
              selectedName={person?.fullName}
              onChange={setPerson}
            />
          </div>
          <Button size="sm" variant="outline" disabled={!person} loading={busy} onClick={withdraw} data-testid="outcomes-withdraw-button">{o.withdrawButton}</Button>
        </div>
      </Card>
    </May>
  );
}
