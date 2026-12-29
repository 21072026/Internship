'use client';

import { tabKeys } from '@/components/ui/rovingKeys';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';

/**
 * The open tab of a page, kept in `?tab=` so it can be linked to and survives a
 * reload. The state beside the URL changes synchronously, for a caller that must
 * show a tab before the browser acts on it. The first tab is the default and
 * leaves the URL clean; an unknown or hidden tab falls back to it.
 */
export function useUrlTab<T extends string>(tabs: readonly T[]): [T, (key: T) => void] {
  const urlTab = useSearchParams().get('tab');
  const [chosen, setChosen] = useState(urlTab);
  useEffect(() => { setChosen(urlTab); }, [urlTab]);
  const first = tabs[0];
  const select = useCallback((key: T) => {
    setChosen(key);
    window.history.replaceState(null, '', key === first ? window.location.pathname : `?tab=${key}`);
  }, [first]);
  return [tabs.find((key) => key === chosen) ?? first, select];
}

/** The tab strip of one page (its sections). Links between pages are a `<nav>`, not this. */
export function TabStrip<T extends string>({ label, tabs, active, onSelect, idPrefix, testId, className = '' }: {
  label: string;
  tabs: readonly { key: T; label: string }[];
  active: T;
  onSelect: (key: T) => void;
  /** Each tab gets `<idPrefix>-<key>` as its id and test id. */
  idPrefix: string;
  testId?: string;
  className?: string;
}) {
  return (
    <div
      role="tablist" onKeyDown={tabKeys}
      aria-label={label}
      data-testid={testId}
      className={`flex gap-1 overflow-x-auto whitespace-nowrap border-b border-gray-200 dark:border-gray-800 ${className}`}
    >
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          id={`${idPrefix}-${tab.key}`}
          aria-selected={active === tab.key}
          tabIndex={active === tab.key ? 0 : -1}
          data-testid={`${idPrefix}-${tab.key}`}
          onClick={() => onSelect(tab.key)}
          className={`border-b-2 px-3 py-2 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
            active === tab.key
              ? 'border-blue-600 text-blue-700 dark:text-blue-300'
              : 'border-transparent text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
