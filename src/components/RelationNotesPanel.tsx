'use client';

import { useCallback, useEffect, useState } from 'react';
import { Trash2, Lock, Pencil } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Textarea';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { useT } from '@/i18n/client';
import { useSave } from '@/lib/useSave';
import { loadJson, type LoadState } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { recordChanged } from '@/lib/recordChange';

interface Note {
  id: string;
  body: string;
  createdAt: string;
  author: { fullName: string };
  /** An administrator's note on the pair stands here too; only its writer changes it. */
  mine?: boolean;
}

// Mentor-private notes on a mentorship relation — impressions, prep notes,
// red flags. Visible only to the authoring mentor (and admins); the mentee
// never sees this panel or its data (EPIC: mentor private notes).
export function RelationNotesPanel({ relationId }: { relationId: string }) {
  const t = useT();
  const sendSave = useSave();
  const c = t.relationNotes;
  const [notes, setNotes] = useState<Note[]>([]);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    const got = await loadJson<{ notes?: Note[] }>(`/api/relation-notes?relationId=${relationId}`);
    if (got.state === 'ok') setNotes(got.data.notes ?? []);
    setLoadState(got.state === 'failed' ? 'failed' : 'ready');
  }, [relationId]);
  useEffect(() => { load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    setSaving(true);
    try {
      const res = await sendSave('/api/relation-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relationId, body }),
      });
      if (res.ok) { setBody(''); await load(); recordChanged(); }
    } finally {
      setSaving(false);
    }
  };

  const remove = (id: string) => setDeleteId(id);

  const confirmRemove = async () => {
    if (!deleteId || deleting) return;
    setDeleting(true);
    try {
      await sendSave(`/api/relation-notes/${deleteId}`, { method: 'DELETE' });
      await load();
      recordChanged();
    } finally {
      setDeleting(false);
      setDeleteId(null);
    }
  };

  const startEdit = (n: Note) => { setEditingId(n.id); setEditBody(n.body); };
  const cancelEdit = () => { setEditingId(null); setEditBody(''); };
  const saveEdit = async (id: string) => {
    if (!editBody.trim()) return;
    setSaving(true);
    try {
      const res = await sendSave(`/api/relation-notes/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: editBody }),
      });
      if (res.ok) { cancelEdit(); await load(); recordChanged(); }
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
    <Card data-testid="relation-notes-panel">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-gray-400" /> {c.title}
        </CardTitle>
      </CardHeader>
      <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">{c.hint}</p>

      <form onSubmit={add} className="mb-4">
        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          aria-label={c.placeholder}
          placeholder={c.placeholder}
          rows={3}
          maxLength={5000}
          showCounter
          wrapperClassName="mb-2"
        />
        <Button type="submit" size="sm" loading={saving} disabled={!body.trim()}>{c.add}</Button>
      </form>

      {loadState === 'failed' && <LoadErrorLine onRetry={() => void load()} testId="relation-notes-load-error" />}
      {notes.length === 0 ? (
        loadState === 'ready' && <p className="text-sm text-gray-400 text-center py-4">{c.none}</p>
      ) : (
        <div className="space-y-3">
          {notes.map((n) => (
            <div key={n.id} className="rounded-lg border border-gray-100 dark:border-gray-800 p-3">
              {editingId === n.id ? (
                <div>
                  <Textarea aria-label={t.common.edit}
                    value={editBody}
                    onChange={(e) => setEditBody(e.target.value)}
                    rows={3}
                    maxLength={5000}
                    showCounter
                    wrapperClassName="mb-2"
                  />
                  <div className="flex gap-2">
                    <Button size="sm" loading={saving} disabled={!editBody.trim()} onClick={() => saveEdit(n.id)}>{t.common.save}</Button>
                    <Button size="sm" variant="outline" onClick={cancelEdit}>{t.common.cancel}</Button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-sm text-gray-800 dark:text-gray-200 whitespace-pre-line">{n.body}</p>
                  <div className="flex items-center justify-between mt-2">
                    <p className="text-xs text-gray-400">
                      {n.author.fullName} · <RelativeTime date={n.createdAt} />
                    </p>
                    {n.mine && <div className="flex items-center gap-2">
                      <button onClick={() => startEdit(n)} aria-label={t.common.edit} className="-m-1 p-1.5 text-gray-400 hover:text-blue-600 dark:hover:text-blue-400">
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button onClick={() => remove(n.id)} aria-label={t.common.delete} className="-m-1 p-1.5 text-gray-400 hover:text-red-600 dark:hover:text-red-400">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
    <ConfirmDialog
      open={deleteId !== null}
      message={t.common.confirmDelete}
      cancelLabel={t.common.cancel}
      confirmLabel={t.common.delete}
      variant="danger"
      loading={deleting}
      onConfirm={confirmRemove}
      onCancel={() => setDeleteId(null)}
    />
    </>
  );
}
