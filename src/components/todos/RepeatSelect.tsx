'use client';

import { useT } from '@/i18n/client';
import { TODO_REPEATS, type TodoRepeat } from '@/lib/todoRepeat';

/** How often a to-do comes back once it is ticked; '' is never. */
export function RepeatSelect({ value, onChange, testId, className = '' }: {
  value: TodoRepeat | '';
  onChange: (value: TodoRepeat | '') => void;
  testId: string;
  className?: string;
}) {
  const t = useT();
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as TodoRepeat | '')}
      aria-label={t.todos.repeatLabel}
      title={t.todos.repeatHint}
      data-testid={testId}
      className={`w-full shrink-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-900 sm:w-36 ${className}`}
    >
      <option value="">{t.todos.repeatNever}</option>
      {TODO_REPEATS.map((every) => <option key={every} value={every}>{t.todos.repeats[every]}</option>)}
    </select>
  );
}
