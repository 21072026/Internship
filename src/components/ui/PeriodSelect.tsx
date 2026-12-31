'use client';

import { useState } from 'react';
import { useT } from '@/i18n/client';
import { cn } from '@/components/ui/cn';
import { PERIOD_PRESETS, periodOf, presetOf, type PeriodPreset } from '@/lib/periodPresets';

/**
 * Sets a "from" and a "to" date together: last 30 days, last quarter, this year.
 * The two date fields beside it stay for any other range, which reads "Custom"
 * here. `clearable` adds "any time", for a filter that may be empty.
 */
export function PeriodSelect({ from, to, onChange, clearable, className, disabled, testId = 'period-select' }: {
  from: string;
  to: string;
  onChange: (period: { from: string; to: string }) => void;
  clearable?: boolean;
  className?: string;
  disabled?: boolean;
  testId?: string;
}) {
  const p = useT().period;
  // Two presets can be the same days ("this month" on the 7th): keep the one that was picked.
  const [picked, setPicked] = useState<PeriodPreset | null>(null);
  const kept = picked && periodOf(picked);
  const current = kept && kept.from === from && kept.to === to ? picked : presetOf(from, to);
  return (
    <select
      aria-label={p.label}
      value={current}
      disabled={disabled}
      onChange={(e) => {
        const next = e.target.value;
        if (next === 'custom') return;
        setPicked(next === '' ? null : (next as PeriodPreset));
        onChange(next === '' ? { from: '', to: '' } : periodOf(next as PeriodPreset));
      }}
      className={cn('rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100', className)}
      data-testid={testId}
    >
      {(clearable || current === '') && <option value="">{p.any}</option>}
      {current === 'custom' && <option value="custom">{p.custom}</option>}
      {PERIOD_PRESETS.map((key) => <option key={key} value={key}>{p[key]}</option>)}
    </select>
  );
}
