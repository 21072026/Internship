'use client';

import type { Ref } from 'react';
import { Textarea } from '@/components/ui/Textarea';
import { useT } from '@/i18n/client';
import { CALL_DIRECTIONS, CALL_MINUTES_MAX, type CallDirection } from '@/lib/callDetails';
import { canBeAttempt } from '@/lib/interactionOutcome';
import { INTERACTION_TYPES, type InteractionType } from '@/lib/interactionTypes';
import { TEXT_LIMITS } from '@/lib/textLimits';

// The fields of one interaction, shared by the form that logs it
// (AddInteractionForm) and the one that corrects it on the sales lead page
// (InteractionEditForm, #4273). Controlled; each form owns its write.

export interface InteractionValue {
  type: InteractionType;
  /** A `datetime-local` value, or a bare day for a log that never had a time. */
  date: string;
  /** An attempt nobody answered (#3902); offered only where one is possible. */
  notReached: boolean;
  /** A call's direction and length (#4162): optional, asked for on a Call only. */
  direction: CallDirection | '';
  minutes: string;
  subject: string;
  notes: string;
}

/** `<input type="datetime-local">`'s value for `d` in the browser's own zone. */
export function localDateTimeValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The local wall time the input holds, as the instant the server stores; a bare day passes through. */
export function dateTimeToIso(value: string): string {
  if (!value.includes('T')) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toISOString();
}

const LABEL = 'flex flex-col gap-0.5 text-xs text-gray-600 dark:text-gray-400';
const FIELD = 'rounded-lg border border-gray-300 px-2 py-1 text-sm';

export function InteractionFields({
  value,
  onChange,
  notesRef,
  dayOnly = false,
  testIdPrefix = 'interaction-form',
}: {
  value: InteractionValue;
  onChange: (next: InteractionValue) => void;
  notesRef?: Ref<HTMLTextAreaElement>;
  dayOnly?: boolean;
  testIdPrefix?: string;
}) {
  const t = useT();
  const l = t.logInteraction;
  const set = (patch: Partial<InteractionValue>) => onChange({ ...value, ...patch });
  const today = localDateTimeValue(new Date()).slice(0, 10);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <label className={LABEL}>
          {l.type}
          <select value={value.type} onChange={(e) => set({ type: e.target.value as InteractionType })} className={FIELD} data-testid={`${testIdPrefix}-type`}>
            {INTERACTION_TYPES.map((ty) => (
              <option key={ty} value={ty}>{t.interactionTypes[ty]}</option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          {l.date}
          <input
            type={dayOnly ? 'date' : 'datetime-local'}
            value={value.date}
            max={dayOnly ? today : `${today}T23:59`}
            required
            onChange={(e) => set({ date: e.target.value })}
            className={FIELD}
            data-testid={`${testIdPrefix}-date`}
          />
        </label>
      </div>
      {canBeAttempt(value.type) && (
        <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300">
          <input type="checkbox" checked={value.notReached} onChange={(e) => set({ notReached: e.target.checked })} data-testid={`${testIdPrefix}-not-reached`} />
          {l.notReached}
        </label>
      )}
      {value.type === 'Call' && (
        <div className="flex flex-wrap gap-2">
          <label className={LABEL}>
            {l.callDirection}
            <select value={value.direction} onChange={(e) => set({ direction: e.target.value as CallDirection | '' })} className={FIELD} data-testid={`${testIdPrefix}-direction`}>
              <option value="">{l.callDirectionNone}</option>
              {CALL_DIRECTIONS.map((d) => (
                <option key={d} value={d}>{l.callDirections[d]}</option>
              ))}
            </select>
          </label>
          {!value.notReached && (
            <label className={LABEL}>
              {l.callMinutes}
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={CALL_MINUTES_MAX}
                step={1}
                value={value.minutes}
                onChange={(e) => set({ minutes: e.target.value })}
                className={`w-28 ${FIELD}`}
                data-testid={`${testIdPrefix}-minutes`}
              />
            </label>
          )}
        </div>
      )}
      <input
        type="text"
        value={value.subject}
        onChange={(e) => set({ subject: e.target.value })}
        maxLength={TEXT_LIMITS.interactionSubject}
        placeholder={l.subject}
        aria-label={l.subject}
        className={`w-full ${FIELD}`}
        data-testid={`${testIdPrefix}-subject`}
      />
      <Textarea
        ref={notesRef}
        value={value.notes}
        onChange={(e) => set({ notes: e.target.value })}
        rows={2}
        maxLength={TEXT_LIMITS.interactionNotes}
        placeholder={l.notes}
        aria-label={l.notes}
        showCounter
        data-testid={`${testIdPrefix}-notes`}
      />
    </>
  );
}
