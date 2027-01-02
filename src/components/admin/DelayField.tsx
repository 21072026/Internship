'use client';

import { useId, useState } from 'react';
import { Input } from '@/components/ui/Input';
import { useLocale } from '@/i18n/client';
import { DELAY_UNITS, splitDelay, type DelayUnit } from '@/lib/durationText';

/**
 * A waiting time as a number and a unit ("3 days") instead of a sum in minutes.
 * What is stored stays minutes, never more than `max`.
 */
export function DelayField({ label, hint, value, max, onChange, testId }: {
  label: string;
  hint?: string;
  value: number;
  max: number;
  onChange: (minutes: number) => void;
  testId: string;
}) {
  const locale = useLocale();
  const id = useId();
  // Kept here: 60 typed as minutes must not turn into "1 hour" under the cursor.
  const [unit, setUnit] = useState<DelayUnit>(() => splitDelay(value).unit);
  const count = Math.round(value / DELAY_UNITS[unit]);
  const set = (n: number, u: DelayUnit) => {
    const most = Math.floor(max / DELAY_UNITS[u]);
    onChange(Math.min(most, Math.max(0, Math.trunc(n) || 0)) * DELAY_UNITS[u]);
  };
  const unitName = (u: DelayUnit) =>
    new Intl.NumberFormat(locale, { style: 'unit', unit: u, unitDisplay: 'long' }).formatToParts(count).find((p) => p.type === 'unit')?.value ?? u;

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">{label}</label>
      <div className="flex gap-2">
        <div className="w-28 shrink-0">
          <Input id={id} type="number" min={0} max={Math.floor(max / DELAY_UNITS[unit])} step={1} value={count} onChange={(e) => set(Number(e.target.value), unit)} data-testid={testId} />
        </div>
        <select
          aria-label={label}
          value={unit}
          onChange={(e) => { const u = e.target.value as DelayUnit; setUnit(u); set(count, u); }}
          data-testid={`${testId}-unit`}
          className="min-h-11 w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
        >
          {(Object.keys(DELAY_UNITS) as DelayUnit[]).map((u) => <option key={u} value={u}>{unitName(u)}</option>)}
        </select>
      </div>
      {hint && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{hint}</p>}
    </div>
  );
}
