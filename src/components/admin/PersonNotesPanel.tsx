'use client';

import { useState } from 'react';
import { Lock, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { useShortList } from '@/components/ui/ShortList';
import { Textarea } from '@/components/ui/Textarea';
import { useT } from '@/i18n/client';
import { May, useMay, useWholeOrg } from '@/lib/adminTierClient';
import { recordChanged } from '@/lib/recordChange';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { usePanelData } from '@/lib/usePanelData';
import { useSave } from '@/lib/useSave';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';

interface Note {
  id: string;
  body: string;
  createdAt: string;
  author: string | null;
  mine: boolean;
  /** Written on the pair: the mentor reads it too. */
  shared: boolean;
}

const json = (method: string, body: unknown) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/**
 * What the team knows about a person, in one list: the administration's own
 * notes and those a mentor of theirs reads too. With `relationId` (a running
 * pair) a new note can be one of the second kind.
 */
export function PersonNotesPanel({ userId, relationId = null }: { userId: string; relationId?: string | null }) {
  const t = useT();
  const c = t.personNotes;
  const base = `/api/admin/people/${userId}/notes`;
  const { data, failed, closed, reload } = usePanelData<{ notes: Note[] }>(base);
  const sendSave = useSave();
  const confirm = useConfirm();
  const mayWrite = useMay('relation.write');
  const wholeOrg = useWholeOrg();
  const [body, setBody] = useState('');
  const [share, setShare] = useState(false);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const list = useShortList(data?.notes ?? [], 5, 'person-notes-more');
  useUnsavedChanges(body.trim() !== '' || (!!editing && editing.body !== data?.notes.find((n) => n.id === editing.id)?.body));

  const urlOf = (n: Note) => (n.shared ? `/api/relation-notes/${n.id}` : `${base}/${n.id}`);
  const send = async (url: string, init: RequestInit) => {
    setSaving(true);
    try {
      const res = await sendSave(url, init);
      if (res.ok) { reload(); recordChanged(); }
      return res.ok;
    } finally {
      setSaving(false);
    }
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = body.trim();
    if (!text) return;
    const ok = share && relationId
      ? await send('/api/relation-notes', json('POST', { relationId, body: text }))
      : await send(base, json('POST', { body: text }));
    if (!ok) return;
    // Words typed while it was saving stay; sharing is asked for again with every note.
    setBody((now) => (now.trim() === text ? '' : now));
    setShare(false);
  };
  const remove = async (n: Note) => {
    if (await confirm({ message: t.common.confirmDelete, confirmLabel: t.common.delete, danger: true })) await send(urlOf(n), { method: 'DELETE' });
  };

  if (closed) return null;
  return (
    <Card data-testid="person-notes">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Lock className="h-4 w-4 text-gray-400" aria-hidden /> {c.title}</CardTitle>
      </CardHeader>
      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">{c.hint}</p>
      <May permission="relation.write">
        <form onSubmit={add} className="mb-4 space-y-2">
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} aria-label={c.placeholder} placeholder={c.placeholder} rows={2} maxLength={TEXT_LIMITS.personNote} />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="sm" loading={saving && !editing} disabled={!body.trim()}>{c.add}</Button>
            {relationId && (
              <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} data-testid="person-note-share" />
                {t.relationNotes.share}
              </label>
            )}
          </div>
        </form>
      </May>
      {failed && <LoadErrorLine onRetry={reload} testId="person-notes-load-error" />}
      {data && data.notes.length === 0 && <p className="text-sm text-gray-500">{c.none}</p>}
      <ul className="space-y-3">
        {list.shown.map((n) => (
          <li key={n.id} className="rounded-lg border border-gray-100 p-3 dark:border-gray-800" data-testid={`person-note-${n.id}`}>
            {editing?.id === n.id ? (
              <div className="space-y-2">
                <Textarea aria-label={t.common.edit} value={editing.body} onChange={(e) => setEditing({ id: n.id, body: e.target.value })} rows={3} maxLength={TEXT_LIMITS.personNote} />
                <div className="flex gap-2">
                  <Button size="sm" loading={saving} disabled={!editing.body.trim()} onClick={async () => { if (await send(urlOf(n), json('PATCH', { body: editing.body.trim() }))) setEditing(null); }}>{t.common.save}</Button>
                  <Button size="sm" variant="outline" onClick={() => setEditing(null)}>{t.common.cancel}</Button>
                </div>
              </div>
            ) : (
              <>
                <p className="whitespace-pre-line break-words text-sm text-gray-800 dark:text-gray-200">{n.body}</p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <p className="text-xs text-gray-500">
                    {n.author && <>{n.author} · </>}<RelativeTime date={n.createdAt} />
                    {n.shared && <> · {t.relationNotes.shared}</>}
                  </p>
                  {mayWrite && (
                    <div className="flex items-center gap-2 print:hidden">
                      {n.mine && (
                        <button type="button" onClick={() => setEditing({ id: n.id, body: n.body })} aria-label={t.common.edit} title={t.common.edit} className="-m-1 p-1.5 text-gray-400 hover:text-blue-600 dark:hover:text-blue-400">
                          <Pencil className="h-4 w-4" />
                        </button>
                      )}
                      {(n.mine || wholeOrg) && (
                        <button type="button" onClick={() => void remove(n)} aria-label={t.common.delete} title={t.common.delete} className="-m-1 p-1.5 text-gray-400 hover:text-red-600 dark:hover:text-red-400">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
      {list.more}
    </Card>
  );
}
