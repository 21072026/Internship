'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { ListCapNote } from '@/components/ui/ListCapNote';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { Input } from '@/components/ui/Input';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { ACCOUNT_NOTE_KINDS, type AccountNoteKind } from '@/lib/accountNoteRule';
import type { AccountNoteView } from '@/lib/accountNotes';
import { contentLang } from '@/lib/contentLanguage';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { useSave } from '@/lib/useSave';

// What happened with the account itself (#4162): a call with its switchboard,
// a visit, a plain note — nothing that belongs to one lead. The page decides
// who reads and who writes (src/lib/accountNotes.ts).

export interface AccountNotesLabels {
  title: string;
  empty: string;
  kind: string;
  kinds: Record<AccountNoteKind, string>;
  body: string;
  day: string;
  add: string;
  erased: string;
  remove: string;
  removeQuestion: string;
}

const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const NOTES_STEP = 50;

export function AccountNotesCard({
  companyId,
  notes,
  canWrite,
  labels,
}: {
  companyId: string;
  notes: AccountNoteView[];
  canWrite: boolean;
  labels: AccountNotesLabels;
}) {
  const router = useRouter();
  const save = useSave();
  const confirm = useConfirm();
  const [kind, setKind] = useState<AccountNoteKind>('NOTE');
  const [body, setBody] = useState('');
  // Empty = now. A day picked for something that was not written down at once.
  const [day, setDay] = useState('');
  const [saving, setSaving] = useState(false);
  const [limit, setLimit] = useState(NOTES_STEP);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const earlier = day && day !== localDay(new Date());
    const res = await save(`/api/companies/${companyId}/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Midday, so the day stays the day in every zone the page is read in.
      body: JSON.stringify({ kind, body, ...(earlier && { happenedAt: new Date(`${day}T12:00:00`).toISOString() }) }),
    });
    setSaving(false);
    if (!res.ok) return;
    setBody('');
    setDay('');
    router.refresh();
  };

  const remove = async (id: string) => {
    if (!(await confirm({ message: labels.removeQuestion, confirmLabel: labels.remove, danger: true }))) return;
    const res = await save(`/api/companies/${companyId}/notes/${id}`, { method: 'DELETE' });
    if (res.ok) router.refresh();
  };

  return (
    <Card className="mb-6" data-testid="account-notes">
      <CardHeader>
        <CardTitle>{labels.title}</CardTitle>
      </CardHeader>
      {canWrite && (
        <form onSubmit={submit} className="mb-6 space-y-3" data-testid="account-note-form">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              id="account-note-kind"
              name="account-note-kind"
              label={labels.kind}
              value={kind}
              onChange={(e) => setKind(e.target.value as AccountNoteKind)}
              options={ACCOUNT_NOTE_KINDS.map((k) => ({ value: k, label: labels.kinds[k] }))}
              data-testid="account-note-kind"
            />
            <Input
              id="account-note-day"
              name="account-note-day"
              type="date"
              label={labels.day}
              value={day}
              onChange={(e) => setDay(e.target.value)}
              data-testid="account-note-day"
            />
          </div>
          <div>
            <label htmlFor="account-note-body" className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
              {labels.body}
            </label>
            <Textarea
              id="account-note-body"
              name="account-note-body"
              rows={3}
              maxLength={TEXT_LIMITS.accountNote}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              data-testid="account-note-body"
            />
          </div>
          <Button type="submit" size="sm" loading={saving} disabled={!body.trim()} data-testid="account-note-save">
            {labels.add}
          </Button>
        </form>
      )}
      {notes.length === 0 ? (
        <p className="text-sm text-gray-500">{labels.empty}</p>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-gray-800" data-testid="account-notes-list">
          {notes.slice(0, limit).map((n) => (
            <li key={n.id} className="py-3 text-sm" data-testid={`account-note-${n.id}`}>
              <div className="flex flex-wrap items-center gap-2 text-gray-500">
                <Badge variant="default">{labels.kinds[n.kind as AccountNoteKind] ?? n.kind}</Badge>
                {n.author && <span>{n.author}</span>}
                <RelativeTime date={n.happenedAt} />
                {n.deletable && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="ml-auto"
                    onClick={() => remove(n.id)}
                    data-testid={`account-note-remove-${n.id}`}
                  >
                    {labels.remove}
                  </Button>
                )}
              </div>
              {n.body ? (
                <p lang={contentLang(n.body)} className="mt-1 whitespace-pre-line break-words text-gray-700 dark:text-gray-300">
                  {n.body}
                </p>
              ) : (
                <p className="mt-1 text-gray-500">{labels.erased}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      <ListCapNote hasMore={notes.length > limit} limit={limit} step={NOTES_STEP} onLimit={setLimit} />
    </Card>
  );
}
