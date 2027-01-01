'use client';

/**
 * One choice out of a few, as chips: the status a queue or a list is narrowed
 * to. `count` says how many rows wait behind the chip. `'aria-pressed'` carries
 * the choice, so colour is not the only sign of it.
 */
export function FilterChips<V extends string>({ options, value, onChange, testId }: {
  options: { value: V; label: string; count?: number }[];
  value: V;
  onChange: (value: V) => void;
  /** Each chip is `<testId>-<value>`, the empty value `<testId>-all`. */
  testId: string;
}) {
  return (
    <>
      {options.map((o) => (
        <button
          key={o.value || 'all'}
          type="button"
          aria-pressed={value === o.value}
          data-testid={`${testId}-${o.value.toLowerCase() || 'all'}`}
          onClick={() => onChange(o.value)}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
            value === o.value
              ? 'bg-blue-600 text-white'
              : 'bg-gray-100 text-gray-700 hover:bg-blue-50 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
          }`}
        >
          {o.count === undefined ? o.label : `${o.label}: ${o.count}`}
        </button>
      ))}
    </>
  );
}
