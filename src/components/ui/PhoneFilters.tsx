'use client';

import { useId, useState, type ReactNode } from 'react';
import { Filter, X } from 'lucide-react';
import { useT } from '@/i18n/client';

/**
 * Filters that fold behind one button on a phone, where five stacked selects
 * pushed the list below the first screen. From `sm` up the button is gone and
 * the children sit in the surrounding flex row as if this were not here.
 * `active` counts the filters in use, so a folded filter is never a secret.
 * `onClear` drops every filter of the list; its button shows while one is in use.
 */
export function PhoneFilters({ label, active, onClear, children }: { label: string; active: number; onClear?: () => void; children: ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        data-testid="phone-filters-toggle"
        className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-700 sm:hidden dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
      >
        <Filter className="h-4 w-4" aria-hidden="true" />
        {label}
        {active > 0 && (
          <span className="rounded-full bg-blue-600 px-1.5 text-xs font-medium text-white" data-testid="phone-filters-count">{active}</span>
        )}
      </button>
      <div id={id} className={`${open ? 'flex' : 'hidden'} w-full flex-col gap-2 sm:contents`}>
        {children}
        {onClear && active > 0 && (
          <button
            type="button"
            onClick={onClear}
            data-testid="filters-clear"
            className="inline-flex min-h-11 items-center gap-1 self-start rounded-lg px-2 text-sm text-blue-600 hover:underline sm:min-h-9 sm:self-end dark:text-blue-400"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            {t.common.clearFilters}
          </button>
        )}
      </div>
    </>
  );
}
