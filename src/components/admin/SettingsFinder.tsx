'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Search } from 'lucide-react';
import { useT } from '@/i18n/client';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { matchesSearch } from '@/lib/searchText';

interface Hit { key: string; label: string; tab: string; target: HTMLElement | null }

const SHOWN = 8;

/** What a label says, without the control, badge or hint that may sit inside it. */
const textOf = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

/**
 * Finds a setting by its name or its hint, across every tab (docs/lists.md).
 * It reads the labels the page itself has drawn, so it lists exactly the fields
 * this organization has and needs no index to keep in step.
 */
export function SettingsFinder({ tabs, onSearch, onOpen }: {
  tabs: { key: string; label: string }[];
  /** The reader is about to search: draw the tabs that were not opened yet. */
  onSearch: () => void;
  /** Opens a tab; the field is then scrolled to and focused. */
  onOpen: (tab: string) => void;
}) {
  const t = useT();
  const id = useId();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);

  useFilterAnnouncement(q.trim() !== '' ? resultCountMessage(t.a11y, hits.length) : null);

  const find = (value: string) => {
    if (!value.trim()) return setHits([]);
    const found: Hit[] = [];
    for (const { key, label } of tabs) {
      if (matchesSearch(value, [label])) found.push({ key, label, tab: key, target: null });
      for (const panel of document.querySelectorAll(`[data-settings-tab="${key}"]`)) {
        for (const field of panel.querySelectorAll('label, h2, h3')) {
          const name = textOf(field);
          const hint = field.parentElement ? textOf(field.parentElement).slice(0, 400) : '';
          if (!name || !matchesSearch(value, [name, hint])) continue;
          if (found.some((h) => h.tab === key && h.label === name)) continue;
          found.push({ key: `${key}-${found.length}`, label: name, tab: key, target: field as HTMLElement });
        }
      }
    }
    // A name that matches is what was looked for; a hint that mentions it comes after.
    found.sort((a, b) => Number(matchesSearch(value, [b.label])) - Number(matchesSearch(value, [a.label])));
    setHits(found.slice(0, SHOWN));
  };

  const search = (value: string) => { setQ(value); find(value); };

  // Cards that load their own data name their fields a moment later: look again.
  const latest = useRef(find);
  useEffect(() => { latest.current = find; });
  useEffect(() => {
    if (!q.trim()) return;
    const timers = [500, 1500].map((ms) => setTimeout(() => latest.current(q), ms));
    return () => timers.forEach(clearTimeout);
  }, [q]);

  // `?find=` comes from the command palette; opening a hit drops it with the old tab.
  const asked = useSearchParams().get('find');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!asked) return;
    setQ(asked);
    input.current?.focus();
    latest.current(asked);
  }, [asked]);

  const open = (hit: Hit) => {
    onOpen(hit.tab);
    setQ('');
    setHits([]);
    // The tab is drawn first; a hidden field can be neither scrolled to nor focused.
    if (hit.target) requestAnimationFrame(() => requestAnimationFrame(() => {
      const label = hit.target as HTMLLabelElement;
      label.scrollIntoView({ block: 'center' });
      label.control?.focus({ preventScroll: true });
    }));
  };

  return (
    <div className="mb-4 max-w-md">
      <label htmlFor={id} className="sr-only">{t.settings.find}</label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden="true" />
        <input
          ref={input}
          id={id}
          type="search"
          value={q}
          onFocus={onSearch}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && hits[0]) { e.preventDefault(); open(hits[0]); }
            if (e.key === 'Escape') search('');
          }}
          placeholder={t.settings.find}
          className="block min-h-11 w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
          data-testid="settings-find"
        />
      </div>
      {q.trim() !== '' && (hits.length > 0 ? (
        <ul className="mt-2 divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white dark:divide-gray-800 dark:border-gray-700 dark:bg-gray-900" data-testid="settings-find-results">
          {hits.map((hit) => (
            <li key={hit.key}>
              <button type="button" onClick={() => open(hit)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-800">
                <span className="min-w-0 break-words text-gray-900 dark:text-gray-100">{hit.label}</span>
                {hit.target && <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{tabs.find((x) => x.key === hit.tab)?.label}</span>}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400" data-testid="settings-find-none">{t.settings.findNone}</p>
      ))}
    </div>
  );
}
