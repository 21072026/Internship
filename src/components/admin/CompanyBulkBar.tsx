'use client';

import { STICKY_BAR } from '@/components/ui/stickyBar';
import { useState, type ReactNode } from 'react';
import { useSession } from 'next-auth/react';
import { Archive, ArchiveRestore, ListChecks } from 'lucide-react';
import { useT } from '@/i18n/client';
import type { TagOption } from '@/components/TagFilter';
import { BulkAttribute } from '@/components/admin/BulkAttribute';
import type { useListAttributes } from '@/components/admin/AttributeFilter';
import { GiveTodoForm } from '@/components/admin/GiveTodoForm';
import { OptionsError } from '@/components/ui/OptionsError';
import { useStaffOptions } from '@/lib/useOptions';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { useSave } from '@/lib/useSave';
import { May } from '@/lib/adminTierClient';

/**
 * Select what is on screen, then do one thing to all of it: name an owner where
 * the accounts have one (PUT /api/companies/owner), put a tag on them or take it off
 * (PUT /api/companies/tags), give a to-do about each, or send them to the archive
 * and back (PUT /api/companies/archive).
 */
export function CompanyBulkBar({
  ids,
  selected,
  onSelect,
  team,
  tags,
  attributes,
  archived,
  onDone,
  rest,
}: {
  /** The accounts on screen. */
  ids: string[];
  selected: string[];
  onSelect: (ids: string[]) => void;
  /** Who can own an account; empty where accounts have no owner. */
  team: { id: string; fullName: string }[];
  /** The organisation's labels; empty while there are none. */
  tags: TagOption[];
  /** The organisation's own attributes of companies. */
  attributes: ReturnType<typeof useListAttributes>['items'];
  /** The list on screen is the archive. */
  archived: boolean;
  onDone: () => void;
  /** The offer to tick the pages behind this one. */
  rest?: ReactNode;
}) {
  const t = useT();
  const c = t.companiesPage.ownerBulk;
  const a = t.companiesPage.archiving;
  const save = useSave();
  const write = useAdminWrite();
  const toast = useToast();
  const [ownerId, setOwnerId] = useState('');
  const [busy, setBusy] = useState(false);
  const [moving, setMoving] = useState(false);
  const [tagId, setTagId] = useState('');
  const [tagging, setTagging] = useState<'add' | 'remove' | null>(null);
  const [giving, setGiving] = useState(false);
  const { data: session } = useSession();
  const staff = useStaffOptions(giving);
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

  const label = async (action: 'add' | 'remove') => {
    setTagging(action);
    const res = await write('/api/companies/tags', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyIds: selected, tagId, action }),
    });
    setTagging(null);
    if (!res.ok) return;
    const { changed, atLimit } = (await res.json()) as { changed: number; atLimit: number };
    const said = (action === 'add' ? t.tags.companiesTagged : t.tags.companiesUntagged).replace('{n}', String(changed));
    toast(atLimit > 0 ? `${said} ${t.tags.companiesAtLimit.replace('{n}', String(atLimit))}` : said, atLimit > 0 && changed === 0 ? 'error' : 'success');
    setTagId('');
    onDone();
  };

  const move = async (companyIds: string[], into: boolean) => {
    setMoving(true);
    const res = await write('/api/companies/archive', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyIds, archived: into }),
    });
    setMoving(false);
    if (!res.ok) return;
    const { changed, openRoles } = (await res.json()) as { changed: string[]; openRoles: number };
    const said = [
      changed.length > 0 || openRoles === 0 ? (into ? a.bulkArchived : a.bulkRestored).replace('{n}', String(changed.length)) : '',
      openRoles > 0 ? a.bulkOpenRoles.replace('{n}', String(openRoles)) : '',
    ].filter(Boolean).join(' ');
    toast(said, changed.length > 0 ? 'success' : 'error', into && changed.length > 0 ? { label: t.common.undo, onClick: () => void move(changed, false) } : undefined);
    onDone();
  };

  return (
    <div className={`mb-4 flex flex-wrap items-center gap-3 text-sm ${selected.length > 0 ? STICKY_BAR : ''}`}>
      <label className="flex min-h-11 items-center gap-2 text-gray-600 dark:text-gray-300">
        <input type="checkbox" checked={allSelected} onChange={() => onSelect(allSelected ? [] : ids)} data-testid="companies-select-all" />
        {c.selectAll}
      </label>
      {rest}
      {selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" data-testid="companies-owner-bar">
          <span className="text-gray-600 dark:text-gray-300">{c.selected.replace('{count}', String(selected.length))}</span>
          {team.length > 0 && (
            <>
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
            </>
          )}
          {tags.length > 0 && (
            <May permission="company.write">
              <select
                aria-label={t.tags.label}
                data-testid="companies-tag-pick"
                value={tagId}
                onChange={(e) => setTagId(e.target.value)}
                className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm"
              >
                <option value="">{t.tags.label}</option>
                {tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
              </select>
              {tagId && (
                <>
                  <Button size="sm" variant="outline" loading={tagging === 'add'} disabled={tagging !== null} onClick={() => void label('add')} data-testid="companies-tag-add">{t.tags.bulkAdd}</Button>
                  <Button size="sm" variant="outline" loading={tagging === 'remove'} disabled={tagging !== null} onClick={() => void label('remove')} data-testid="companies-tag-remove">{t.tags.bulkRemove}</Button>
                </>
              )}
            </May>
          )}
          <BulkAttribute target="COMPANY" attributes={attributes} ids={selected} onDone={onDone} />
          <May permission="company.write"><Button size="sm" variant="outline" loading={moving} onClick={() => void move(selected, !archived)} data-testid="companies-bulk-archive">
            {archived ? <ArchiveRestore className="h-4 w-4" aria-hidden /> : <Archive className="h-4 w-4" aria-hidden />}
            {archived ? a.restoreIt : a.archiveIt}
          </Button></May>
          <May permission="company.write"><Button size="sm" variant="outline" aria-expanded={giving} onClick={() => setGiving((on) => !on)} data-testid="companies-bulk-todo">
            <ListChecks className="h-4 w-4" aria-hidden />
            {t.todos.giveMany}
          </Button></May>
          <Button size="sm" variant="ghost" onClick={() => onSelect([])}>{c.clear}</Button>
        </div>
      )}
      {giving && selected.length > 0 && (
        <div className="w-full rounded-lg border border-gray-200 p-3 dark:border-gray-700" data-testid="companies-todo-form">
          <p className="text-xs text-gray-500 dark:text-gray-400">{t.todos.giveManyHint}</p>
          <GiveTodoForm
            body={{ companyIds: selected }}
            people={staff.items.map((s) => ({ value: s.id, label: s.fullName }))}
            me={session?.user.id ?? ''}
            onDone={(count) => {
              toast(t.todos.givenMany.replace('{n}', String(count)), 'success');
              setGiving(false);
              onSelect([]);
            }}
          />
          <OptionsError of={[staff]} />
        </div>
      )}
    </div>
  );
}
