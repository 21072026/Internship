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
import { useT } from '@/i18n/client';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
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

interface NoteValue { kind: AccountNoteKind; body: string; day: string }

/** What a note is made of: the same fields for writing one and for correcting one. */
function NoteFields({ prefix, labels, value, onChange }: { prefix: string; labels: AccountNotesLabels; value: NoteValue; onChange: (v: NoteValue) => void }) {
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          id={`${prefix}-kind`}
          name={`${prefix}-kind`}
          label={labels.kind}
          value={value.kind}
          onChange={(e) => onChange({ ...value, kind: e.target.value as AccountNoteKind })}
          options={ACCOUNT_NOTE_KINDS.map((k) => ({ value: k, label: labels.kinds[k] }))}
          data-testid={`${prefix}-kind`}
        />
        <Input
          id={`${prefix}-day`}
          name={`${prefix}-day`}
          type="date"
          label={labels.day}
          value={value.day}
          onChange={(e) => onChange({ ...value, day: e.target.value })}
          data-testid={`${prefix}-day`}
        />
      </div>
      <div>
        <label htmlFor={`${prefix}-body`} className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
          {labels.body}
        </label>
        <Textarea
          id={`${prefix}-body`}
          name={`${prefix}-body`}
          rows={3}
          maxLength={TEXT_LIMITS.accountNote}
          value={value.body}
          onChange={(e) => onChange({ ...value, body: e.target.value })}
          data-testid={`${prefix}-body`}
        />
      </div>
    </>
  );
}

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
  const t = useT();
  const router = useRouter();
  const save = useSave();
  const confirm = useConfirm();
  const [kind, setKind] = useState<AccountNoteKind>('NOTE');
  const [body, setBody] = useState('');
  // Empty = now. A day picked for something that was not written down at once.
  const [day, setDay] = useState('');
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<(NoteValue & { id: string; was: NoteValue }) | null>(null);
  useUnsavedChanges(body.trim() !== '' || (!!editing && (editing.body !== editing.was.body || editing.kind !== editing.was.kind || editing.day !== editing.was.day)));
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

  const startEdit = (n: AccountNoteView) => {
    const was: NoteValue = { kind: n.kind as AccountNoteKind, body: n.body, day: localDay(new Date(n.happenedAt)) };
    setEditing({ id: n.id, ...was, was });
  };

  const correct = async (n: AccountNoteView) => {
    if (!editing) return;
    setSaving(true);
    // The hour it was written at stays unless another day is picked.
    const happenedAt = editing.day && editing.day !== editing.was.day
      ? editing.day === localDay(new Date()) ? new Date().toISOString() : new Date(`${editing.day}T12:00:00`).toISOString()
      : n.happenedAt;
    const res = await save(`/api/companies/${companyId}/notes/${n.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: editing.kind, body: editing.body, happenedAt }),
    });
    setSaving(false);
    if (!res.ok) return;
    setEditing(null);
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
          <NoteFields prefix="account-note" labels={labels} value={{ kind, body, day }} onChange={(v) => { setKind(v.kind); setBody(v.body); setDay(v.day); }} />
          <Button type="submit" size="sm" loading={saving && !editing} disabled={!body.trim()} data-testid="account-note-save">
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
              {editing?.id === n.id ? (
                <div className="space-y-3">
                  <NoteFields prefix="account-note-edit" labels={labels} value={editing} onChange={(v) => setEditing({ ...editing, ...v })} />
                  <div className="flex gap-2">
                    <Button type="button" size="sm" loading={saving} disabled={!editing.body.trim()} onClick={() => void correct(n)} data-testid="account-note-edit-save">{t.common.save}</Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setEditing(null)}>{t.common.cancel}</Button>
                  </div>
                </div>
              ) : (<>
              <div className="flex flex-wrap items-center gap-2 text-gray-500">
                <Badge variant="default">{labels.kinds[n.kind as AccountNoteKind] ?? n.kind}</Badge>
                {n.author && <span>{n.author}</span>}
                <RelativeTime date={n.happenedAt} />
                {(n.editable || n.deletable) && <span className="ml-auto" />}
                {n.editable && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => startEdit(n)} data-testid={`account-note-edit-${n.id}`}>
                    {t.common.edit}
                  </Button>
                )}
                {n.deletable && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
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
              </>)}
            </li>
          ))}
        </ul>
      )}
      <ListCapNote hasMore={notes.length > limit} limit={limit} step={NOTES_STEP} onLimit={setLimit} />
    </Card>
  );
}
