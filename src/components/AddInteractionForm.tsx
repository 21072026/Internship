'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Textarea';
import { apiFailure } from '@/lib/apiFailure';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { useLocale, useT } from '@/i18n/client';
import { INTERACTION_TYPES, type InteractionType } from '@/lib/interactionTypes';
import { CALL_DIRECTIONS, CALL_MINUTES_MAX, type CallDirection } from '@/lib/callDetails';
import { canBeAttempt } from '@/lib/interactionOutcome';
import { stageAdvanceFrom, useStageAdvanceToast } from '@/components/useStageAdvanceToast';
import { useToast } from '@/components/ui/Toast';
import { FollowUpFields, type FollowUpValue } from '@/components/FollowUpFields';
import { FollowUpNotifyFields, useFollowUpNotify, type NotifyRecipient } from '@/components/FollowUpNotify';
import { NEXT_ACTION_NOTE_MAX, parseNextActionDate, parseNextActionTime } from '@/lib/nextActionRule';
import { followUpNoteMissing, isHandoffAction, type HandoffAction } from '@/lib/leadHandoffRule';
import { formatDate } from '@/lib/relativeTime';

/** The record's follow-up as it stands (#4052): the interaction form must not replace it silently. */
export interface CurrentFollowUp {
  at: string | null;
  time: string | null;
  type: string | null;
  note: string | null;
}

/**
 * What the interaction does to the follow-up (#4052):
 * - `keep`: nothing (the default when one exists);
 * - `new`: set one — when there is none, or after "Complete follow-up" cleared it;
 * - `complete`: this interaction did it — it is closed as completed, then a new one is set;
 * - `edit`: it is corrected in place, prefilled, not counted as completed.
 */
type NextMode = 'keep' | 'new' | 'complete' | 'edit';

// Compact "log an interaction" form — admins on the candidate detail screen
// (parity with what a mentor can do, #707) and a sales rep on their lead page
// (#2580). Posts to /api/interactions (ADMIN or the relation's owner) and calls
// onAdded() to refresh the list.
//
// `draft` (#3737, sales lead page only): each new `draft.nonce` opens the form
// with the given type and notes and focuses the notes — nothing is posted until
// the person presses the button. Without it the form behaves as before.
export interface InteractionFormDraft {
  nonce: number;
  type?: InteractionType;
  notes?: string;
  /** Called after the interaction this draft opened is saved; dropped on Cancel or by the next draft. */
  onLogged?: () => unknown;
}

/** `<input type="datetime-local">`'s value for `d` in the browser's own zone. */
export function localDateTimeValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The local wall time the input holds, as the instant the server stores; a bare day passes through. */
function dateTimeToIso(value: string): string {
  if (!value.includes('T')) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toISOString();
}

export function AddInteractionForm({
  relationId,
  onAdded,
  draft,
  addLabel,
  hideOpener = false,
  nextFollowUp,
}: {
  relationId: string;
  onAdded: () => void;
  draft?: InteractionFormDraft | null;
  /** The closed form's button text; defaults to "+ Log interaction". */
  addLabel?: string;
  /** The page opens the form itself (a header button sending a `draft`, #4049): no link of its own while closed. */
  hideOpener?: boolean;
  /**
   * "Set the next follow-up" (#4052, sales lead page): after the interaction is
   * saved — and the follow-up it completes cleared — the next one is written
   * through the same follow-up write as the follow-up panel, optionally with a
   * note to a colleague (#4051, `recipients`). Absent: no such section.
   */
  nextFollowUp?: { recipients?: NotifyRecipient[]; current?: CurrentFollowUp | null };
}) {
  const t = useT();
  const stageAdvanceToast = useStageAdvanceToast();
  const [open, setOpen] = useState(false);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const [type, setType] = useState<InteractionType>('Meeting');
  // Date AND time, in the person's own zone (#3901): a log typed as a bare day
  // was stored as UTC midnight and read "01:00" in Berlin, and two logs of one
  // day did not sort in the order they happened. Defaults to now.
  const [date, setDate] = useState(() => localDateTimeValue(new Date()));
  const [subject, setSubject] = useState('');
  // An attempt nobody answered (#3902) — offered only where one is possible.
  const [notReached, setNotReached] = useState(false);
  const attemptable = canBeAttempt(type);
  // A call's direction and length (#4162): optional, asked for on a Call only.
  const [direction, setDirection] = useState<CallDirection | ''>('');
  const [minutes, setMinutes] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The open draft's "after saving" step, if it has one (#3803). Held in a ref:
  // it belongs to this draft only, and Cancel or a newer draft discards it.
  const afterLogged = useRef<(() => unknown) | null>(null);
  const toast = useToast();
  const locale = useLocale();
  const [nextOn, setNextOn] = useState(false);
  const emptyNext: FollowUpValue = { action: 'call', date: '', time: '', note: '' };
  const [next, setNext] = useState<FollowUpValue>(emptyNext);
  const notify = useFollowUpNotify(nextFollowUp?.recipients);
  // Opened by "Complete follow-up" (#3803): the follow-up is cleared as completed anyway.
  const [completing, setCompleting] = useState(false);
  const [mode, setMode] = useState<NextMode>('keep');
  const current = nextFollowUp?.current && (nextFollowUp.current.at || nextFollowUp.current.note) ? nextFollowUp.current : null;
  const choosing = !!current && !completing;
  const effectiveMode: NextMode = choosing ? mode : nextOn ? 'new' : 'keep';
  const resetNext = () => {
    setNextOn(false);
    setNext(emptyNext);
    setMode('keep');
    notify.reset();
  };
  const pickMode = (m: NextMode) => {
    setMode(m);
    setError(null);
    if (m === 'edit' && current) {
      const type = isHandoffAction(current.type) ? current.type : null;
      setNext({ action: (type ?? (current.note ? 'other' : 'call')) as HandoffAction, date: current.at ? current.at.slice(0, 10) : '', time: current.time ?? '', note: current.note ?? '' });
    } else if (m === 'complete') {
      setNext(emptyNext);
    }
  };
  const currentLine = current
    ? [
        current.at ? formatDate(new Date(current.at), locale, { timeZone: 'UTC', day: 'numeric', month: 'long' }) + (current.time ? ` ${current.time}` : '') : null,
        isHandoffAction(current.type) && current.type !== 'other' ? t.leadHandoff.actions[current.type] : null,
        current.note,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  const close = () => {
    afterLogged.current = null;
    setCompleting(false);
    resetNext();
    setOpen(false);
  };

  useEffect(() => {
    if (!draft) return;
    afterLogged.current = draft.onLogged ?? null;
    setCompleting(!!draft.onLogged);
    setDate(localDateTimeValue(new Date()));
    setNotReached(false);
    setDirection('');
    setMinutes('');
    setOpen(true);
    setError(null);
    if (draft.type) setType(draft.type);
    if (draft.notes !== undefined) setNotes(draft.notes);
    // After the form has rendered (it may have been closed a moment ago).
    const id = window.setTimeout(() => notesRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [draft]);

  /** The next follow-up's refusal before anything is saved, or null. */
  const nextProblem = (): string | null => {
    if (!nextFollowUp || effectiveMode === 'keep') return null;
    if (!next.date || !parseNextActionDate(next.date).ok) return t.followUp.invalidDate;
    if (!parseNextActionTime(next.time).ok) return t.followUp.invalidTime;
    if (followUpNoteMissing(next.action, next.note)) return t.leadHandoff.errors.note_required;
    if (next.note.trim().length > NEXT_ACTION_NOTE_MAX) return t.followUp.tooLong.replace('{max}', String(NEXT_ACTION_NOTE_MAX));
    return notify.problem();
  };

  /** Writes the next follow-up (the panel's own write), then the colleague's note. */
  const saveNext = async (m: NextMode): Promise<void> => {
    // "This interaction did it": the follow-up is closed as completed first, so the history says so.
    if (m === 'complete') {
      const done = await fetch(`/api/mentorship/${relationId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nextActionAt: null, nextActionNote: null, nextActionTime: null, nextActionType: null, nextActionCompleted: true }),
      }).catch(() => null);
      if (!done?.ok) {
        toast(t.logInteraction.nextFailed, 'error');
        return;
      }
    }
    const res = await fetch(`/api/mentorship/${relationId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nextActionAt: next.date, nextActionNote: next.note.trim() || null, nextActionTime: next.time || null, nextActionType: next.action ?? null }),
    }).catch(() => null);
    if (!res?.ok) {
      toast(t.logInteraction.nextFailed, 'error');
      return;
    }
    if (notify.active) {
      const sentTo = await notify.send(relationId, next.date, next.time || null);
      if (sentTo === null) toast(t.followUp.notifyFailed, 'error');
      else toast((m === 'edit' ? t.logInteraction.nextUpdatedNotified : t.logInteraction.nextSavedNotified).replace('{name}', () => sentTo));
      return;
    }
    toast(m === 'edit' ? t.logInteraction.nextUpdated : t.logInteraction.nextSaved);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notes.trim()) return;
    const problem = nextProblem();
    if (problem) {
      setError(problem);
      return;
    }
    const nextMode: NextMode = nextFollowUp ? effectiveMode : 'keep';
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/interactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          relationId,
          date: dateTimeToIso(date),
          subject: subject || undefined,
          notes,
          type,
          ...(attemptable && notReached ? { outcome: 'NOT_REACHED' } : {}),
          ...(type === 'Call' && direction ? { callDirection: direction } : {}),
          ...(type === 'Call' && !notReached && minutes ? { callMinutes: Number(minutes) } : {}),
        }),
      });
      if (res.ok) {
        setSubject('');
        setNotes('');
        setType('Meeting');
        setNotReached(false);
        setDirection('');
        setMinutes('');
        const after = afterLogged.current;
        // Captured before close() resets the section.
        const pending = nextMode !== 'keep' ? () => saveNext(nextMode) : null;
        afterLogged.current = null;
        setOpen(false);
        // The follow-up this interaction completes is cleared first, then the next one is set.
        await after?.();
        await pending?.();
        resetNext();
        onAdded();
        // A first contact moved the lead on (#3746): say so, with an Undo that
        // moves it back through the same stage write path a board drag uses.
        const advance = stageAdvanceFrom(await res.json().catch(() => null));
        if (advance) stageAdvanceToast(relationId, advance, onAdded);
      } else {
        setError(apiFailure(res, await res.json().catch(() => null), t, { fallback: t.logInteraction.failed }));
      }
    } catch {
      setError(t.logInteraction.failed);
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    if (hideOpener) return null;
    return (
      <button
        type="button"
        onClick={() => {
          // "Now" is when the form opens, not when the page was rendered.
          setDate(localDateTimeValue(new Date()));
          setOpen(true);
        }}
        className="mt-2 text-xs font-medium text-blue-600 hover:text-blue-700"
        data-testid="interaction-form-open"
      >
        + {addLabel ?? t.logInteraction.add}
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="mt-2 space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
      {/* What this form is for, next to the follow-up's own line (#3652): what
          already happened goes here; what comes next goes into the follow-up. */}
      <p className="text-xs text-gray-600 dark:text-gray-400" data-testid="interaction-form-hint">{t.logInteraction.hint}</p>
      <div className="flex flex-wrap gap-2">
        <label className="flex flex-col gap-0.5 text-xs text-gray-600 dark:text-gray-400">
          {t.logInteraction.type}
          <select
            value={type}
            onChange={(e) => setType(e.target.value as InteractionType)}
            className="rounded-lg border border-gray-300 px-2 py-1 text-sm"
            data-testid="interaction-form-type"
          >
            {INTERACTION_TYPES.map((ty) => (
              <option key={ty} value={ty}>{t.interactionTypes[ty]}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-0.5 text-xs text-gray-600 dark:text-gray-400">
          {t.logInteraction.date}
          <input
            type="datetime-local"
            value={date}
            max={`${localDateTimeValue(new Date()).slice(0, 10)}T23:59`}
            required
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-gray-300 px-2 py-1 text-sm"
            data-testid="interaction-form-date"
          />
        </label>
      </div>
      {attemptable && (
        <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300">
          <input
            type="checkbox"
            checked={notReached}
            onChange={(e) => setNotReached(e.target.checked)}
            data-testid="interaction-form-not-reached"
          />
          {t.logInteraction.notReached}
        </label>
      )}
      {type === 'Call' && (
        <div className="flex flex-wrap gap-2">
          <label className="flex flex-col gap-0.5 text-xs text-gray-600 dark:text-gray-400">
            {t.logInteraction.callDirection}
            <select
              value={direction}
              onChange={(e) => setDirection(e.target.value as CallDirection | '')}
              className="rounded-lg border border-gray-300 px-2 py-1 text-sm"
              data-testid="interaction-form-direction"
            >
              <option value="">{t.logInteraction.callDirectionNone}</option>
              {CALL_DIRECTIONS.map((d) => (
                <option key={d} value={d}>{t.logInteraction.callDirections[d]}</option>
              ))}
            </select>
          </label>
          {!notReached && (
            <label className="flex flex-col gap-0.5 text-xs text-gray-600 dark:text-gray-400">
              {t.logInteraction.callMinutes}
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={CALL_MINUTES_MAX}
                step={1}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                className="w-28 rounded-lg border border-gray-300 px-2 py-1 text-sm"
                data-testid="interaction-form-minutes"
              />
            </label>
          )}
        </div>
      )}
      <input
        type="text"
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
        aria-label={t.logInteraction.subject}
        placeholder={t.logInteraction.subject}
        className="w-full rounded-lg border border-gray-300 px-2 py-1 text-sm"
      />
      <Textarea
        ref={notesRef}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        rows={2}
        maxLength={TEXT_LIMITS.interactionNotes}
        aria-label={t.logInteraction.notes}
        placeholder={t.logInteraction.notes}
        showCounter
      />
      {nextFollowUp && (
        <div className="rounded-lg border border-gray-200 bg-white p-2.5 dark:border-gray-700 dark:bg-gray-900" data-testid="interaction-next" data-mode={effectiveMode}>
          {current && (
            <p className="mb-2 text-xs text-gray-600 dark:text-gray-400" data-testid="interaction-next-current">
              <span className="font-medium text-gray-700 dark:text-gray-200">{t.logInteraction.currentLabel}:</span> {currentLine}
            </p>
          )}
          {current && completing && (
            <p className="mb-2 text-xs text-gray-600 dark:text-gray-400" data-testid="interaction-next-will-complete">{t.logInteraction.willComplete}</p>
          )}
          {choosing ? (
            <div role="radiogroup" aria-label={t.logInteraction.currentLabel} className="space-y-1">
              {(['keep', 'complete', 'edit'] as const).map((m) => (
                <label key={m} className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
                  <input type="radio" name={`interaction-next-mode-${relationId}`} checked={mode === m} disabled={busy} onChange={() => pickMode(m)} data-testid={`interaction-next-mode-${m}`} />
                  {m === 'keep' ? t.logInteraction.choiceKeep : m === 'complete' ? t.logInteraction.choiceComplete : t.logInteraction.choiceEdit}
                </label>
              ))}
            </div>
          ) : (
            <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-200">
              <input type="checkbox" checked={nextOn} disabled={busy} onChange={(e) => setNextOn(e.target.checked)} data-testid="interaction-next-toggle" />
              {t.logInteraction.nextToggle}
            </label>
          )}
          {effectiveMode !== 'keep' && (
            <div className="mt-2">
              <FollowUpFields
                value={next}
                onChange={setNext}
                idPrefix={`interaction-next-${relationId}`}
                testIdPrefix="interaction-next"
                actions
                quickDates
                disabled={busy}
              />
              <FollowUpNotifyFields state={notify} idPrefix={`interaction-next-${relationId}`} testIdPrefix="interaction-next" disabled={busy} />
            </div>
          )}
        </div>
      )}
      {error && <p className="text-xs text-red-600" role="alert">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={busy} disabled={!notes.trim()}>{t.logInteraction.add}</Button>
        <Button type="button" size="sm" variant="outline" onClick={close}>{t.common.cancel}</Button>
      </div>
    </form>
  );
}
