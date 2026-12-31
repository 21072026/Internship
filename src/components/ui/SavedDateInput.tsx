'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * A date that is stored as soon as it is chosen, without a Save button. A date
 * picked in the calendar is complete and stored at once. A typed one passes
 * through half-written dates (the year 0002 on the way to 2027), so it is stored
 * when the reader leaves the field or presses Enter; Escape drops it.
 */
export function SavedDateInput({ value, onSave, disabled, ...rest }: {
  /** YYYY-MM-DD, or '' for none. */
  value: string;
  onSave: (value: string) => void;
  disabled?: boolean;
  id?: string;
  className?: string;
  'aria-label'?: string;
  'data-testid'?: string;
}) {
  const [draft, setDraft] = useState(value);
  const typing = useRef(false);
  useEffect(() => { setDraft(value); }, [value]);

  const store = (next: string) => {
    typing.current = false;
    if (next !== value) onSave(next);
  };

  return (
    <input
      {...rest}
      type="date"
      value={draft}
      disabled={disabled}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); store(draft); }
        else if (e.key === 'Escape') { typing.current = false; setDraft(value); }
        else if (/^(\d|Arrow(Up|Down)|Backspace|Delete)$/.test(e.key)) typing.current = true;
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        if (!typing.current) store(e.target.value);
      }}
      onBlur={(e) => {
        // A half-typed date reads as empty; only a field cleared on purpose is stored so.
        if (e.target.validity.badInput) { typing.current = false; setDraft(value); return; }
        store(draft);
      }}
    />
  );
}
