'use client';

import { useState } from 'react';
import { useT } from '@/i18n/client';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useSave } from '@/lib/useSave';
import { May } from '@/lib/adminTierClient';

/** Select what is on screen, then name one owner for all of it (PUT /api/companies/owner). */
export function AccountOwnerBar({
  ids,
  selected,
  onSelect,
  team,
  onDone,
}: {
  /** The accounts on screen. */
  ids: string[];
  selected: string[];
  onSelect: (ids: string[]) => void;
  team: { id: string; fullName: string }[];
  onDone: () => void;
}) {
  const t = useT();
  const c = t.companiesPage.ownerBulk;
  const save = useSave();
  const toast = useToast();
  const [ownerId, setOwnerId] = useState('');
  const [busy, setBusy] = useState(false);
  const allSelected = ids.length > 0 && ids.every((id) => selected.includes(id));

  const apply = async () => {
    setBusy(true);
    const res = await save('/api/companies/owner', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyIds: selected, ownerId: ownerId === 'none' ? null : ownerId }),
    });
    setBusy(false);
    if (!res.ok) return;
    const { updated } = await res.json();
    toast(c.done.replace('{count}', String(updated)), 'success');
    setOwnerId('');
    onDone();
  };

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
      <label className="flex min-h-11 items-center gap-2 text-gray-600 dark:text-gray-300">
        <input type="checkbox" checked={allSelected} onChange={() => onSelect(allSelected ? [] : ids)} data-testid="companies-select-all" />
        {c.selectAll}
      </label>
      {selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" data-testid="companies-owner-bar">
          <span className="text-gray-600 dark:text-gray-300">{c.selected.replace('{count}', String(selected.length))}</span>
          <select
            aria-label={t.companiesPage.ownerFilter.label}
            data-testid="companies-owner-pick"
            value={ownerId}
            onChange={(e) => setOwnerId(e.target.value)}
            className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm"
          >
            <option value="">{c.pick}</option>
            {team.map((m) => <option key={m.id} value={m.id}>{m.fullName}</option>)}
            <option value="none">{t.companiesPage.ownerFilter.none}</option>
          </select>
          <May permission="company.write"><Button size="sm" variant="outline" disabled={!ownerId} loading={busy} onClick={() => void apply()} data-testid="companies-owner-apply">
            {c.apply}
          </Button></May>
          <Button size="sm" variant="ghost" onClick={() => onSelect([])}>{c.clear}</Button>
        </div>
      )}
    </div>
  );
}
