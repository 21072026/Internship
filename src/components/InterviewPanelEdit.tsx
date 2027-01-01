'use client';

import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { ColleagueChecklist } from '@/components/ColleagueChecklist';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useT } from '@/i18n/client';
import { apiFailure } from '@/lib/apiFailure';
import { changedFields } from '@/lib/changedFields';
import { sendRequest } from '@/lib/sendRequest';
import { viewerWallClock } from '@/lib/timezone';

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

  const start = () => {
    setTitle(opened.title);
    setWhen(opened.when);
    setChosen(new Set(members));
    setError(null);
    setOpen(true);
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

  return (
    <form onSubmit={save} className="mt-4 space-y-4 border-t border-gray-100 pt-4 dark:border-gray-800" data-testid="panel-edit-form">
      <p className="text-sm text-gray-500">{P.editHint}</p>
      <Input id="panel-edit-title" label={P.panelTitle} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} data-testid="panel-edit-title" />
      {panel.meetingId ? (
        <p className="text-sm text-gray-500">{P.editMeetingTime}</p>
      ) : (
        <Input id="panel-edit-when" label={P.scheduledAt} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} data-testid="panel-edit-when" />
      )}
      <ColleagueChecklist
        legend={P.interviewers}
        chosen={chosen}
        onChange={setChosen}
        first={roster.map((r) => ({
          id: r.userId, name: r.name ?? '–', locked: !!r.submittedAt,
          note: r.submittedAt ? <span className="text-gray-500"> · {P.editScored}</span> : undefined,
        }))}
        testId="panel-edit-member"
      />
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={busy} disabled={chosen.size === 0} data-testid="panel-edit-save">{t.common.save}</Button>
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setOpen(false)}>{t.common.cancel}</Button>
      </div>
    </form>
  );
}
