'use client';

// How long before a meeting people are reminded (#1636): up to four times,
// pressed rather than typed as minutes. The stored value stays "1440,60".

import { useId } from 'react';
import { useLocale } from '@/i18n/client';
import { MAX_LEADS, parseLeadList } from '@/lib/meetingReminderLeads';

const OFFERED = [2880, 1440, 120, 60, 30, 15];

export function ReminderLeadsField({ label, hint, value, onChange }: { label: string; hint: string; value: string; onChange: (value: string) => void }) {
  const locale = useLocale();
  const id = useId();
  const chosen = parseLeadList(value) ?? [];
  const words = (minutes: number) => {
    const [n, unit] = minutes % 1440 === 0 ? [minutes / 1440, 'day'] : minutes % 60 === 0 ? [minutes / 60, 'hour'] : [minutes, 'minute'];
    return new Intl.NumberFormat(locale, { style: 'unit', unit: unit as string, unitDisplay: 'long' }).format(n as number);
  };
  const toggle = (minutes: number) => {
    const next = chosen.includes(minutes) ? chosen.filter((m) => m !== minutes) : [...chosen, minutes];
    onChange(next.sort((a, b) => b - a).join(', '));
  };
  return (
    <div role="group" aria-labelledby={id} data-testid="meeting-reminder-leads">
      <p id={id} className="mb-1.5 text-sm font-medium text-gray-700 dark:text-gray-300">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {[...new Set([...OFFERED, ...chosen])].sort((a, b) => b - a).map((minutes) => {
          const on = chosen.includes(minutes);
          return (
            <button
              key={minutes}
              type="button"
              aria-pressed={on}
              disabled={!on && chosen.length >= MAX_LEADS}
              onClick={() => toggle(minutes)}
              className={`rounded-full border px-3 py-1 text-sm disabled:opacity-50 ${on ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 text-gray-700 hover:border-blue-500 dark:border-gray-700 dark:text-gray-300'}`}
            >
              {words(minutes)}
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-xs text-gray-500">{hint}</p>
    </div>
  );
}
