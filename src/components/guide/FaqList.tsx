'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { faqAnchor, filterFaq, type FaqItem } from '@/lib/affiliateFaq';
import { useT } from '@/i18n/client';
import { resultCountMessage, useFilterAnnouncement } from '@/hooks/useFilterAnnouncement';

// The searchable FAQ of a guide page (#4243). The page reads the questions on the
// server and passes them in as props, so the dictionary block never ships to the
// browser; this component only filters and opens them. A question is a <details>
// with the id `faq-<id>`, and an address ending in that anchor opens it. The
// result count of a search is spoken through the shared live region (WCAG 4.1.3).

export function FaqList({
  items,
  searchLabel,
  noResults,
  testId,
}: {
  items: FaqItem[];
  searchLabel: string;
  noResults: string;
  testId: string;
}) {
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const inputId = useId();
  const shown = useMemo(() => filterFaq(items, query), [items, query]);
  const t = useT();
  useFilterAnnouncement(query.trim() ? resultCountMessage(t.a11y, shown.length) : null);

  // Open the question the address points at, now and on every later anchor jump.
  useEffect(() => {
    const read = () => {
      const hash = decodeURIComponent(window.location.hash.slice(1));
      const hit = items.find((i) => faqAnchor(i.id) === hash);
      if (!hit) return;
      // A search left in the box may be hiding the question the address asks for.
      setQuery('');
      setOpenId(hit.id);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, [items]);

  return (
    <div className="space-y-3" data-testid={testId}>
      <label htmlFor={inputId} className="sr-only">{searchLabel}</label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
        <input
          id={inputId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={searchLabel}
          className="w-full rounded-md border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
          data-testid={`${testId}-search`}
        />
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-gray-600 dark:text-gray-400" data-testid={`${testId}-empty`}>{noResults}</p>
      ) : (
        <ul className="divide-y divide-gray-200 dark:divide-gray-800">
          {shown.map((item) => (
            <li key={item.id}>
              <details
                id={faqAnchor(item.id)}
                className="group scroll-mt-20 py-2"
                open={openId === item.id}
                onToggle={(e) => {
                  const open = (e.currentTarget as HTMLDetailsElement).open;
                  if (open) setOpenId(item.id);
                  else if (openId === item.id) setOpenId(null);
                }}
              >
                <summary className="cursor-pointer list-inside text-sm font-medium text-gray-900 dark:text-gray-100">{item.q}</summary>
                <p className="mt-2 pl-5 text-sm leading-relaxed text-gray-700 dark:text-gray-300">{item.a}</p>
              </details>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
