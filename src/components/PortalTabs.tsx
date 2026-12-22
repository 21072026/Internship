'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useT } from '@/i18n/client';

// Section tabs for the mentee portal (#916): the dashboard keeps a short
// summary and the heavier panels live on real sub-routes, so deep links and
// the back button behave. Markup mirrors the admin segmented-control pattern
// (role=tablist/tab + aria-selected, e.g. admin/candidates).
const TABS = [
  { href: '/portal', key: 'summary' },
  { href: '/portal/journey', key: 'journey' },
  { href: '/portal/goals', key: 'goals' },
  { href: '/portal/calendar', key: 'calendar' },
  { href: '/portal/requests', key: 'requests' },
] as const;

export function PortalTabs() {
  const t = useT();
  const pathname = usePathname();
  const row = useRef<HTMLDivElement>(null);
  // One scrolling row on a phone (it wrapped to three): bring the open tab into
  // it by moving the row alone, never the page.
  useEffect(() => {
    const el = row.current;
    const tab = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && tab) el.scrollLeft = tab.offsetLeft - (el.clientWidth - tab.offsetWidth) / 2;
  }, [pathname]);
  return (
    <div ref={row} role="tablist" aria-label={t.portal.dashSubtitle} className="relative mb-6 flex gap-1 overflow-x-auto sm:flex-wrap rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-1">
      {TABS.map(({ href, key }) => {
        const active = href === '/portal' ? pathname === '/portal' : pathname.startsWith(href);
        return (
          <Link
            key={key}
            href={href}
            role="tab"
            aria-selected={active}
            data-testid={`portal-tab-${key}`}
            className={`min-h-11 flex shrink-0 items-center whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors ${
              active
                ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-medium'
                : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800'
            }`}
          >
            {t.portal.tabs[key]}
          </Link>
        );
      })}
    </div>
  );
}
