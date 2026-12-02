'use client';

import { useState } from 'react';
import { Select } from '@/components/ui/Select';
import { useT } from '@/i18n/client';
import { LEAD_NOTE_MAX } from '@/lib/leadNoteRule';

// "Let a colleague know" about a follow-up (#4051/#4052): one block for the
// follow-up form and for the interaction form's "next follow-up". The note goes
// through the lead-note writer (POST /api/sales/leads/[id]/notes with
// `followUp`), so the recipients, the history line, the bell and the mail are
// the note's own (src/lib/leadNotes.ts).

export interface NotifyRecipient {
  id: string;
  fullName: string;
}

export function useFollowUpNotify(recipients: NotifyRecipient[] | undefined) {
  const t = useT();
  const [on, setOn] = useState(false);
  const [who, setWho] = useState('');
  const [note, setNote] = useState('');
  const offered = !!recipients && recipients.length > 0;
  const active = offered && on;
  const reset = () => {
    setOn(false);
    setWho('');
    setNote('');
  };
  /** The refusal to show before anything is saved, or null. */
  const problem = (): string | null => {
    if (!active) return null;
    if (!who) return t.followUp.notifyMissingWho;
    const length = [...note.trim()].length;
    if (length === 0) return t.followUp.notifyMissingNote;
    if (length > LEAD_NOTE_MAX) return t.followUp.notifyTooLong.replace('{max}', String(LEAD_NOTE_MAX));
    return null;
  };
  /** Sends the note about the follow-up saved for `date`/`time`; the colleague's name, or null when it failed. */
  const send = async (relationId: string, date: string, time: string | null): Promise<string | null> => {
    const res = await fetch(`/api/sales/leads/${relationId}/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: note, notifyUserId: who, followUp: { date, time: time || null } }),
    }).catch(() => null);
    if (!res?.ok) return null;
    return recipients?.find((r) => r.id === who)?.fullName ?? '';
  };
  return { offered, active, on, setOn, who, setWho, note, setNote, reset, problem, send, recipients: recipients ?? [] };
}

export type FollowUpNotifyState = ReturnType<typeof useFollowUpNotify>;

export function FollowUpNotifyFields({ state, idPrefix, testIdPrefix, disabled }: { state: FollowUpNotifyState; idPrefix: string; testIdPrefix: string; disabled?: boolean }) {
  const t = useT();
  if (!state.offered) return null;
  return (
    <div className="mt-3 rounded-lg border border-gray-200 p-2.5 dark:border-gray-700" data-testid={`${testIdPrefix}-notify`}>
      <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-200">
        <input type="checkbox" checked={state.on} disabled={disabled} onChange={(e) => state.setOn(e.target.checked)} data-testid={`${testIdPrefix}-notify-toggle`} />
        {t.followUp.notifyToggle}
      </label>
      {state.on && (
        <div className="mt-2 space-y-2">
          <Select
            id={`${idPrefix}-notify-who`}
            label={t.followUp.notifyWho}
            value={state.who}
            disabled={disabled}
            onChange={(e) => state.setWho(e.target.value)}
            options={[{ value: '', label: t.followUp.notifyChoose }, ...state.recipients.map((r) => ({ value: r.id, label: r.fullName }))]}
            data-testid={`${testIdPrefix}-notify-who`}
          />
          <label htmlFor={`${idPrefix}-notify-note`} className="block text-sm font-medium text-gray-700 dark:text-gray-300">
            {t.followUp.notifyNote}
          </label>
          <textarea
            id={`${idPrefix}-notify-note`}
            value={state.note}
            disabled={disabled}
            onChange={(e) => state.setNote(e.target.value)}
            rows={2}
            maxLength={LEAD_NOTE_MAX + 20}
            placeholder={t.followUp.notifyPlaceholder}
            className="block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
            data-testid={`${testIdPrefix}-notify-note`}
          />
          <p className="text-xs text-gray-500 dark:text-gray-400">{t.followUp.notifyHint}</p>
        </div>
      )}
    </div>
  );
}
