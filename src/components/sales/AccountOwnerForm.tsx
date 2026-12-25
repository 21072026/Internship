'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { useSave } from '@/lib/useSave';

// Names who looks after an account (#4162) on the account page — for an admin
// or the sales dispatcher; the page decides (src/lib/accountOwnerAccess.ts).

export interface AccountOwnerLabels {
  label: string;
  none: string;
  change: string;
  nobody: string;
  save: string;
  /** "{name}" is the person just chosen. */
  saved: string;
  cleared: string;
  hint: string;
}

type Person = { id: string; fullName: string };

export function AccountOwnerForm({
  companyId,
  current,
  candidates,
  labels,
}: {
  companyId: string;
  current: Person | null;
  candidates: Person[];
  labels: AccountOwnerLabels;
}) {
  const router = useRouter();
  const save = useSave();
  const [value, setValue] = useState(current?.id ?? '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  // Somebody who has left still owns the account until it is given to another
  // person: keep them in the list, or the form would show "nobody".
  const people = current && !candidates.some((c) => c.id === current.id) ? [current, ...candidates] : candidates;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage('');
    const res = await save(`/api/companies/${companyId}/owner`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ownerId: value || null }),
    });
    setSaving(false);
    if (!res.ok) return;
    const name = people.find((p) => p.id === value)?.fullName;
    setMessage(name ? labels.saved.replace('{name}', name) : labels.cleared);
    router.refresh();
  };

  return (
    <form onSubmit={submit} className="mb-6 space-y-2" data-testid="account-owner-form">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[12rem] flex-1">
          <Select
            id="account-owner"
            name="account-owner"
            label={labels.change}
            aria-describedby="account-owner-hint"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            options={[{ value: '', label: labels.nobody }, ...people.map((p) => ({ value: p.id, label: p.fullName }))]}
            data-testid="account-owner-select"
          />
        </div>
        <Button type="submit" size="sm" loading={saving} disabled={value === (current?.id ?? '')} data-testid="account-owner-save">
          {labels.save}
        </Button>
      </div>
      <p id="account-owner-hint" className="text-xs text-gray-500">
        {labels.hint}
      </p>
      <p aria-live="polite" className="text-sm text-green-700 dark:!text-green-300" data-testid="account-owner-saved">
        {message}
      </p>
    </form>
  );
}
