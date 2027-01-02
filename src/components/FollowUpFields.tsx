'use client';

import type { ReactNode } from 'react';
import { Input } from '@/components/ui/Input';
import { QuickDays } from '@/components/ui/QuickDays';
import { useT } from '@/i18n/client';
import { NEXT_ACTION_NOTE_MAX } from '@/lib/nextActionRule';
import { HANDOFF_ACTIONS, type HandoffAction } from '@/lib/leadHandoffRule';

// One follow-up editor (#3903): WHAT is next (the hand-off's quick picks), WHEN
// (quick days or a day, plus an optional time) and the words. The hand-off
// dialog and the sales follow-up panel both render it, so the two screens offer
// the same fields with the same rule — `other` IS the words and needs some
// (followUpNoteMissing in leadHandoffRule.ts, the route's `note_required`).
// Controlled and presentation only: each caller owns its state and its write.

export interface FollowUpValue {
  /** Absent where the screen offers no picks (the internship follow-up). */
  action?: HandoffAction | null;
  date: string;
  time: string;
  note: string;
}

export function FollowUpFields({
  value,
  onChange,
  idPrefix,
  testIdPrefix,
  actions = false,
  quickDates = false,
  disabled = false,
  autoFocus = false,
  notePlaceholder,
  images,
  onPasteImages,
}: {
  value: FollowUpValue;
  onChange: (next: FollowUpValue) => void;
  /** Unique per page: the inputs' ids (labels point at them). */
  idPrefix: string;
  /** `follow-up` on the panel, `lead-handoff` in the dialog: `<prefix>-date`, `-time`, `-note`, `-action-<a>`, `-quick-<days>`. */
  testIdPrefix: string;
  /** Offer the quick picks (what is next). */
  actions?: boolean;
  /** Offer "Today · Tomorrow · 3 days · 1 week · 2 weeks". */
  quickDates?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  /** The placeholder when the pick does not make the words the step. */
  notePlaceholder?: string;
  /** The image strip under the note (#3932, FollowUpImagePicker); absent = no images on this form. */
  images?: ReactNode;
  /** A screenshot pasted into the note field (Ctrl+V) goes here instead of into the text. */
  onPasteImages?: (files: File[]) => void;
}) {
  const t = useT();
  const h = t.leadHandoff;
  const set = (patch: Partial<FollowUpValue>) => onChange({ ...value, ...patch });
  const noteIsStep = actions && value.action === 'other';

  return (
    <div className="space-y-3">
      {actions && (
        <fieldset>
          <legend className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">{h.actionLabel}</legend>
          <div className="flex flex-wrap gap-2" role="radiogroup">
            {HANDOFF_ACTIONS.map((a) => (
              <label
                key={a}
                className={`inline-flex min-h-11 cursor-pointer items-center rounded-lg border px-3 text-sm ${
                  value.action === a
                    ? 'border-blue-500 bg-blue-50 text-blue-700'
                    : 'border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200'
                }`}
              >
                <input
                  type="radio"
                  name={`${idPrefix}-action`}
                  value={a}
                  checked={value.action === a}
                  disabled={disabled}
                  onChange={() => set({ action: a })}
                  data-testid={`${testIdPrefix}-action-${a}`}
                  className="sr-only"
                />
                {h.actions[a]}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {/* `items-end` (#3976): a label that wraps ("Saat (isteğe bağlı)" in a narrow
          column) must not push its box below its neighbour — the two boxes share
          one baseline whatever the labels do. */}
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,8.5rem)] items-end gap-3">
        <Input
          id={`${idPrefix}-date`}
          type="date"
          label={t.followUp.date}
          value={value.date}
          disabled={disabled}
          autoFocus={autoFocus}
          onChange={(e) => set({ date: e.target.value })}
          data-testid={`${testIdPrefix}-date`}
        />
        {/* Optional (#3901): orders the day's steps; the day alone decides due and overdue. */}
        <Input
          id={`${idPrefix}-time`}
          type="time"
          label={t.followUp.time}
          value={value.time}
          disabled={disabled || !value.date}
          onChange={(e) => set({ time: e.target.value })}
          data-testid={`${testIdPrefix}-time`}
        />
      </div>

      {quickDates && <QuickDays value={value.date} onPick={(date) => set({ date })} testId={testIdPrefix} disabled={disabled} />}

      <Input
        id={`${idPrefix}-note`}
        label={t.followUp.note}
        placeholder={noteIsStep ? h.notePlaceholderOther : notePlaceholder ?? t.followUp.notePlaceholder}
        value={value.note}
        maxLength={NEXT_ACTION_NOTE_MAX}
        required={noteIsStep}
        disabled={disabled}
        onChange={(e) => set({ note: e.target.value })}
        onPaste={
          onPasteImages
            ? (e) => {
                const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
                if (files.length) {
                  e.preventDefault();
                  onPasteImages(files);
                }
              }
            : undefined
        }
        data-testid={`${testIdPrefix}-note`}
      />
      {images}
    </div>
  );
}
