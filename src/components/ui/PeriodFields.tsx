'use client';

import type { ReactNode } from 'react';
import { PeriodSelect } from '@/components/ui/PeriodSelect';

/**
 * The period of a report page in one row: the preset, its two dates, and
 * whatever else narrows the figures (`children`). An emptied date is ignored,
 * a report always has a period. Not printed: the sheet names the dates itself.
 */
export function PeriodFields({ from, to, onChange, labels, testId, children }: {
  from: string;
  to: string;
  onChange: (period: { from?: string; to?: string }) => void;
  labels: { from: string; to: string };
  /** The two dates are `<testId>-from` and `<testId>-to`. */
  testId: string;
  children?: ReactNode;
}) {
  const date = (key: 'from' | 'to') => (
    <label className="text-sm max-sm:min-w-0 max-sm:flex-1">
      <span className="mb-1.5 block font-medium text-gray-700 dark:text-gray-300">{labels[key]}</span>
      <input
        type="date"
        value={key === 'from' ? from : to}
        {...(key === 'from' ? { max: to } : { min: from })}
        onChange={(e) => e.target.value && onChange({ [key]: e.target.value })}
        data-testid={`${testId}-${key}`}
        className="block w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-900"
      />
    </label>
  );
  return (
    <div className="no-print mb-6 flex flex-wrap items-end gap-3">
      <PeriodSelect from={from} to={to} onChange={onChange} className="px-3 py-2 max-sm:w-full" />
      {date('from')}
      {date('to')}
      {children}
    </div>
  );
}
