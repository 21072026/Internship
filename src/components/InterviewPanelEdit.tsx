'use client';

import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useT } from '@/i18n/client';
import { apiFailure } from '@/lib/apiFailure';
import { changedFields } from '@/lib/changedFields';
import { loadJson } from '@/lib/loadJson';
import { sendRequest } from '@/lib/sendRequest';
import { viewerWallClock } from '@/lib/timezone';

interface Person { id: string; fullName: string; role: string }

/**
 * Correct an open panel (#1893): its title, its time, who scores. The route has
 * the rules; an interviewer who already scored is shown as fixed. A panel that
 * belongs to a scheduled interview takes its time from there.
 */
export function InterviewPanelEdit({ panelId, panel, roster, onDone }: {
  panelId: string;
  panel: { title: string | null; scheduledAt: string | null; meetingId: string | null };
  roster: { userId: string; name: string | null; submittedAt: string | null }[];
  onDone: () => Promise<void>;
}) {
  const t = useT();
  const P = t.interviewPanel;
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState('');
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const opened = {
    title: panel.title ?? '',
    when: panel.scheduledAt ? viewerWallClock(panel.scheduledAt) : '',
  };
  const members = new Set(roster.map((r) => r.userId));

  const loadPeople = async () => {
    const got = await loadJson<{ users?: Person[] }>('/api/users');
    setFailed(got.state !== 'ok');
    if (got.state === 'ok') setPeople((got.data.users ?? []).filter((u) => u.role === 'MENTOR' || u.role === 'ADMIN'));
  };

  const start = () => {
    setTitle(opened.title);
    setWhen(opened.when);
    setChosen(new Set(members));
    setError(null);
    setOpen(true);
    void loadPeople();
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const changed = changedFields({ title: title.trim(), when }, opened);
      const add = [...chosen].filter((id) => !members.has(id));
      const remove = [...members].filter((id) => !chosen.has(id));
      const res = await sendRequest(`/api/interview-panels/${panelId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(changed.title !== undefined ? { title: changed.title || null } : {}),
          ...(changed.when !== undefined ? { scheduledAt: changed.when ? new Date(changed.when).toISOString() : null } : {}),
          ...(add.length > 0 ? { addInterviewerIds: add } : {}),
          ...(remove.length > 0 ? { removeInterviewerIds: remove } : {}),
        }),
      });
      if (!res.ok) {
        setError(apiFailure(res, await res.json().catch(() => ({})), t, { codes: P.errors }));
        return;
      }
      setOpen(false);
      await onDone();
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <Button size="sm" variant="ghost" className="mt-3" onClick={start} data-testid="panel-edit">
        <Pencil className="mr-1.5 h-4 w-4" aria-hidden />{P.edit}
      </Button>
    );
  }

  // Somebody on the panel may no longer be in the list of active colleagues.
  const rows = [
    ...roster.map((r) => ({ id: r.userId, name: r.name ?? '–', scored: !!r.submittedAt })),
    ...(people ?? []).filter((u) => !members.has(u.id)).map((u) => ({ id: u.id, name: u.fullName, scored: false })),
  ];

  return (
    <form onSubmit={save} className="mt-4 space-y-4 border-t border-gray-100 pt-4 dark:border-gray-800" data-testid="panel-edit-form">
      <p className="text-sm text-gray-500">{P.editHint}</p>
      <Input id="panel-edit-title" label={P.panelTitle} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} data-testid="panel-edit-title" />
      {panel.meetingId ? (
        <p className="text-sm text-gray-500">{P.editMeetingTime}</p>
      ) : (
        <Input id="panel-edit-when" label={P.scheduledAt} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} data-testid="panel-edit-when" />
      )}
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-gray-700 dark:text-gray-300">{P.interviewers}</legend>
        {failed && <LoadErrorLine onRetry={() => void loadPeople()} testId="panel-edit-people-error" />}
        <div className="max-h-56 overflow-y-auto">
          {rows.map((r) => (
            <label key={r.id} className="flex min-h-9 cursor-pointer items-center gap-3 rounded-md px-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-800">
              <input
                type="checkbox"
                className="h-6 w-6 shrink-0"
                checked={chosen.has(r.id)}
                disabled={r.scored}
                data-testid={`panel-edit-member-${r.id}`}
                onChange={(e) => setChosen((prev) => {
                  const next = new Set(prev);
                  if (e.target.checked) next.add(r.id);
                  else next.delete(r.id);
                  return next;
                })}
              />
              <span>{r.name}{r.scored && <span className="text-gray-500"> · {P.editScored}</span>}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={busy} disabled={chosen.size === 0} data-testid="panel-edit-save">{t.common.save}</Button>
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setOpen(false)}>{t.common.cancel}</Button>
      </div>
    </form>
  );
}
