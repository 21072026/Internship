'use client';

import { useState } from 'react';
import { useT } from '@/i18n/client';
import { matchesSearch } from '@/lib/searchText';
import { cn } from './cn';
import { Combobox } from './Combobox';
import { Select } from './Select';

/** From this many choices on, scrolling through them is slower than typing. */
export const SEARCH_FROM = 25;

/**
 * A choice among the organization's own records (companies, mentors, skills):
 * a plain `Select` while they are few, a field to type in once they are many. A
 * native list of 200 companies has no search on a phone at all. The pick stays
 * until another one is chosen, so it fits filters and fields that save at once.
 *
 * An option with the value '' is "none / all": the placeholder of the long form,
 * reached there with the ✕. The caller has the options already; for people out
 * of a whole organization use `PersonPicker`, which asks the server.
 */
export function SearchSelect({
  label,
  hideLabel,
  id,
  value,
  onChange,
  options: offered,
  placeholder,
  required,
  disabled,
  small,
  inline,
  className,
  testId,
}: {
  label: string;
  hideLabel?: boolean;
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  /** The low control of a toolbar or a table row. */
  small?: boolean;
  /** The list pushes the content down: inside a table that scrolls sideways, which would cut off a list lying over it. */
  inline?: boolean;
  className?: string;
  testId: string;
}) {
  const t = useT();
  const smallClass = small ? 'min-h-0 px-2.5 py-1.5' : undefined;
  const [term, setTerm] = useState('');
  // A filter from an old link or a saved view, or a field whose record was deleted:
  // without an entry of its own the browser shows the first option ("All").
  const gone = value !== '' && offered.some((o) => o.value !== '') && !offered.some((o) => o.value === value);
  const options = gone ? [...offered, { value, label: t.common.notInList }] : offered;
  const none = options.find((o) => o.value === '');
  const choices = options.filter((o) => o.value !== '');

  if (choices.length < SEARCH_FROM) {
    return (
      <Select
        id={id}
        label={hideLabel ? undefined : label}
        aria-label={hideLabel ? label : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        options={options}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        className={cn(smallClass, className)}
        data-testid={testId}
      />
    );
  }

  const found = choices.filter((o) => matchesSearch(term, [o.label]));
  return (
    <Combobox
      id={id}
      label={label}
      hideLabel={hideLabel}
      value={value}
      selectedName={choices.find((o) => o.value === value)?.label ?? ''}
      options={found.map((o) => ({ id: o.value, label: o.label }))}
      // A field that must not be empty has no "none" to go back to.
      onPick={(picked) => onChange(picked ?? '')}
      onQuery={setTerm}
      status={found.length === 0 ? t.search.noResults : ''}
      placeholder={none?.label ?? placeholder}
      required={required}
      disabled={disabled}
      keepPick
      overlay={!inline}
      className={className}
      inputClassName={smallClass}
      testId={testId}
    />
  );
}
