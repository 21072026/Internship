'use client';

import { useT } from '@/i18n/client';
import { localDayFromToday } from '@/lib/localDay';

const QUICK_DAYS = [
  { days: 0, key: 'quickToday' },
  { days: 1, key: 'quickTomorrow' },
  { days: 3, key: 'quick3Days' },
  { days: 7, key: 'quick1Week' },
  { days: 14, key: 'quick2Weeks' },
] as const;

const CHIP_CLASS =
  'rounded-full border border-gray-300 bg-white px-2.5 py-1 text-xs text-gray-700 hover:border-blue-400 hover:text-blue-700 ' +
  'dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:border-blue-400 dark:hover:text-blue-300 disabled:opacity-50';

/** "Today · Tomorrow · 3 days · 1 week · 2 weeks" under a day field. Chips are `<testId>-quick-<days>`. */
export function QuickDays({ value, onPick, testId, disabled = false, className = '' }: {
  value: string;
  onPick: (day: string) => void;
  testId: string;
  disabled?: boolean;
  className?: string;
}) {
  const t = useT();
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`} role="group" aria-label={t.followUp.quickLabel} data-testid={`${testId}-quick-dates`}>
      <span className="text-xs text-gray-600 dark:text-gray-400">{t.followUp.quickLabel}</span>
      {QUICK_DAYS.map(({ days, key }) => {
        const day = localDayFromToday(days);
        return (
          <button
            key={key}
            type="button"
            className={`${CHIP_CLASS} ${value === day ? '!border-blue-500 !text-blue-700 dark:!text-blue-300' : ''}`}
            aria-pressed={value === day}
            disabled={disabled}
            onClick={() => onPick(day)}
            data-testid={`${testId}-quick-${days}`}
          >
            {t.followUp[key]}
          </button>
        );
      })}
    </div>
  );
}
