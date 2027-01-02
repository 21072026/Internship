'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { useCommitOnLeave } from '@/hooks/useCommitOnLeave';
import { useT } from '@/i18n/client';
import { cn } from './cn';

export interface ComboboxOption {
  id: string;
  /** What the field shows once this option is picked. */
  label: string;
  /** Shown in the list instead of the label. */
  text?: ReactNode;
}

/**
 * The field and the list of a searchable picker: an ARIA 1.2 combobox. Arrows
 * move, Enter picks, Escape closes. It finds nothing by itself: the caller is
 * told what is typed (`onQuery`) and hands back the options. `PersonPicker` asks
 * the server for them, `SearchSelect` filters the ones it has.
 *
 * `value` is the picked id ('' for none), `selectedName` its label. Typing over
 * a pick clears it (`onPick(null)`), so the field never shows one name while
 * holding another id. With `keepPick` the pick stays until another option is
 * chosen or the ✕ is pressed: for a filter, or a field that saves on change,
 * half a typed word must not count as "none".
 */
export function Combobox({
  label,
  hideLabel,
  id,
  value,
  selectedName,
  options,
  onPick,
  onQuery,
  status = '',
  placeholder,
  required,
  disabled,
  keepPick,
  overlay,
  className,
  inputClassName,
  testId,
}: {
  label: string;
  hideLabel?: boolean;
  id?: string;
  value: string;
  selectedName?: string | null;
  options: ComboboxOption[];
  onPick: (id: string | null) => void;
  onQuery: (term: string, open: boolean) => void;
  /** The line under the open list: nothing found, or more than shown. */
  status?: ReactNode;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  keepPick?: boolean;
  /** The list lies over what follows instead of pushing it down. */
  overlay?: boolean;
  className?: string;
  inputClassName?: string;
  testId: string;
}) {
  const t = useT();
  const autoId = useId();
  const inputId = id ?? autoId;
  const listboxId = `${testId}-listbox`;
  const [draft, setDraft] = useState(selectedName ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // The text that was typed: the selected name is not a search term.
  const term = value && draft === (selectedName ?? '') ? '' : draft;
  const query = useRef(onQuery);
  query.current = onQuery;
  useEffect(() => query.current(term, open && !disabled), [term, open, disabled]);

  // The parent reset or replaced the pick (form cleared, a preset applied) or
  // learned its name: show it. A pick cleared by typing here is not a reset,
  // the draft is what is being typed.
  const last = useRef({ value, selectedName });
  useEffect(() => {
    const before = last.current;
    last.current = { value, selectedName };
    if (before.value === value && (open || before.selectedName === selectedName)) return;
    if (value) setDraft(selectedName ?? '');
    else if (!open) setDraft('');
  }, [value, selectedName, open]);

  useEffect(() => setActive(-1), [term]);
  // Moving through a long list with the arrows keeps the marked row in sight.
  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${listboxId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open, listboxId]);

  function pick(option: ComboboxOption) {
    setDraft(option.label);
    setOpen(false);
    onPick(option.id);
  }

  function clear() {
    last.current = { value: '', selectedName: null };
    onPick(null);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      if (open && active >= 0 && options[active]) {
        e.preventDefault();
        pick(options[active]);
      }
    } else if (e.key === 'Escape') {
      if (open) {
        // Closing the list must not also close the dialog around it.
        e.stopPropagation();
        setOpen(false);
      }
    }
  }

  // At the release of the press, not before: a list that stands in the page takes
  // its height with it, and the button being pressed would move away.
  const onBlur = useCommitOnLeave(() => {
    setOpen(false);
    // Leaving the field with half a name typed: show the pick again, if any.
    if (value) setDraft(selectedName ?? '');
    else if (keepPick) setDraft('');
  });

  const showList = open && options.length > 0;

  return (
    <div className={cn('w-full', overlay && 'relative', className)} data-testid={testId}>
      <label htmlFor={inputId} className={hideLabel ? 'sr-only' : 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5'}>
        {label}
        {required && <span className="text-red-500 ml-1">*</span>}
      </label>
      <div className="relative">
        <input
          id={inputId}
          data-testid={`${testId}-input`}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showList}
          // Only while the listbox exists: an IDREF to a missing element is an axe violation.
          aria-controls={showList ? listboxId : undefined}
          aria-activedescendant={showList && active >= 0 ? `${listboxId}-${active}` : undefined}
          aria-describedby={`${testId}-status`}
          aria-required={required || undefined}
          // A kept pick is what the field shows, so the browser's own check fits it.
          required={keepPick ? required : undefined}
          autoComplete="off"
          disabled={disabled}
          value={draft}
          placeholder={placeholder}
          onFocus={(e) => {
            setOpen(true);
            // The first key replaces the name instead of being added to it.
            if (keepPick) e.target.select();
          }}
          // A second click into a field that already has the focus opens it again.
          onClick={() => setOpen(true)}
          onBlur={onBlur}
          onChange={(e) => {
            setDraft(e.target.value);
            setOpen(true);
            if (value && !keepPick) clear();
          }}
          onKeyDown={onKeyDown}
          className={cn(
            'block min-h-11 w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 px-3.5 py-2.5 pr-10 text-sm text-gray-900 dark:text-gray-100 transition-colors duration-150 focus:outline-none focus:ring-1 focus:border-blue-500 focus:ring-blue-500 disabled:bg-gray-50 disabled:text-gray-500',
            inputClassName,
          )}
        />
        {value && !disabled && (
          <button
            type="button"
            aria-label={t.personPicker.clear}
            data-testid={`${testId}-clear`}
            onClick={() => {
              setDraft('');
              clear();
            }}
            className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-md text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        {/* Where a list stood before, the arrow says that it still is one. */}
        {keepPick && !value && <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500 dark:text-gray-400" aria-hidden="true" />}
      </div>
      {showList && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={label}
          data-testid={listboxId}
          className={cn(
            'z-20 mt-1 max-h-60 overflow-auto rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 py-1 shadow-lg',
            overlay ? 'absolute left-0 top-full w-full' : 'relative',
          )}
        >
          {options.map((option, i) => (
            <li
              key={option.id}
              id={`${listboxId}-${i}`}
              role="option"
              aria-selected={option.id === value || i === active}
              data-testid={`${testId}-option-${option.id}`}
              // Keep the focus in the input: its blur would close the list before the click.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(option)}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer px-3.5 py-2 text-sm ${
                i === active
                  ? 'bg-blue-100 text-blue-900 dark:bg-blue-900/60 dark:text-blue-100'
                  : 'text-gray-800 dark:text-gray-200'
              }`}
            >
              {option.text ?? option.label}
            </li>
          ))}
        </ul>
      )}
      <p
        id={`${testId}-status`}
        data-testid={`${testId}-status`}
        aria-live="polite"
        className={
          !overlay
            ? 'mt-1 text-xs text-gray-500 dark:text-gray-400'
            : open && status
              ? 'absolute left-0 top-full z-20 mt-1 w-full rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm text-gray-600 shadow-lg dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300'
              : 'sr-only'
        }
      >
        {open ? status : ''}
      </p>
    </div>
  );
}
