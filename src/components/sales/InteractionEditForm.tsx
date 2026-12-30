'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useToast } from '@/components/ui/Toast';
import { InteractionFields, dateTimeToIso, localDateTimeValue, type InteractionValue } from '@/components/InteractionFields';
import { useT } from '@/i18n/client';
import { apiFailure } from '@/lib/apiFailure';
import { canBeAttempt, isAttempt } from '@/lib/interactionOutcome';
import { INTERACTION_TYPES, type InteractionType } from '@/lib/interactionTypes';
import { isDayOnly } from '@/lib/relativeTime';
import { sendRequest } from '@/lib/sendRequest';
import type { LeadInteraction } from './SalesInteractionsCard';

/**
 * Correct or delete a logged interaction on the lead page (#4273), through the
 * PUT/DELETE /api/interactions/[id] the mentor page already uses. Only what
 * changed is sent (#1356): re-sending an untouched date would round it to the
 * minute, and a log that never had a time keeps a bare day.
 */
export function InteractionEditForm({ row, onDone, onCancel }: { row: LeadInteraction; onDone: () => void; onCancel: () => void }) {
  const t = useT();
  const l = t.logInteraction;
  const toast = useToast();
  const confirm = useConfirm();
  const dayOnly = isDayOnly(new Date(row.date));
  const [initial] = useState<InteractionValue>(() => ({
    type: ((INTERACTION_TYPES as readonly string[]).includes(row.type) ? row.type : 'Meeting') as InteractionType,
    date: dayOnly ? row.date.slice(0, 10) : localDateTimeValue(new Date(row.date)),
    notReached: isAttempt(row),
    direction: row.callDirection === 'IN' || row.callDirection === 'OUT' ? row.callDirection : '',
    minutes: row.callMinutes ? String(row.callMinutes) : '',
    subject: row.subject ?? '',
    notes: row.notes,
  }));
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const send = async (init: RequestInit, done: string) => {
    setBusy(true);
    setError('');
    const res = await sendRequest(`/api/interactions/${row.id}`, init);
    setBusy(false);
    if (!res.ok) {
      setError(apiFailure(res, await res.json().catch(() => null), t));
      return;
    }
    toast(done, 'success');
    onDone();
  };

  const save = () => {
    const call = value.type === 'Call';
    const attempt = canBeAttempt(value.type) && value.notReached;
    const changes: Record<string, unknown> = {};
    if (value.type !== row.type) changes.type = value.type;
    if (value.date !== initial.date) changes.date = dateTimeToIso(value.date);
    if (attempt !== initial.notReached) changes.outcome = attempt ? 'NOT_REACHED' : 'REACHED';
    // The server drops what the new type or outcome cannot carry; sending it would be refused.
    if (call && value.direction !== initial.direction) changes.callDirection = value.direction || null;
    if (call && !attempt && value.minutes !== initial.minutes) changes.callMinutes = value.minutes ? Number(value.minutes) : null;
    if (value.subject !== initial.subject) changes.subject = value.subject;
    if (value.notes !== initial.notes) changes.notes = value.notes;
    if (Object.keys(changes).length === 0) return onCancel();
    void send({ method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes) }, l.updated);
  };
  const remove = async () => {
    if (await confirm({ message: l.deleteAsk, confirmLabel: l.delete, danger: true })) void send({ method: 'DELETE' }, l.deleted);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      className="mt-2 space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3"
      data-testid="interaction-edit"
    >
      <InteractionFields value={value} onChange={setValue} dayOnly={dayOnly} testIdPrefix="interaction-edit" />
      {error && <p className="text-xs text-red-600" role="alert" data-testid="interaction-edit-error">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" loading={busy} disabled={busy || !value.notes.trim() || !value.date} data-testid="interaction-edit-save">{l.save}</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancel}>{t.common.cancel}</Button>
        <Button type="button" size="sm" variant="ghost" className="ml-auto !text-red-600 dark:!text-red-400" disabled={busy} onClick={() => void remove()} data-testid="interaction-edit-delete">{l.delete}</Button>
      </div>
    </form>
  );
}
