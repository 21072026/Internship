'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useT } from '@/i18n/client';
import { useAdminNav } from '@/components/AdminNavProvider';
import { AdminNavBadge } from '@/components/AdminNavBadge';
import { navTabsFor } from '@/lib/navLinks';

// The pages of one sidebar row, as tabs above each of them (#4138). Plain links:
// every tab is the page's own URL, so bookmarks, the back button and the page
// gates are untouched. Nothing is drawn on a page without siblings.
export function AdminSectionTabs() {
  const t = useT();
  const pathname = usePathname() ?? '';
  const { links, counts } = useAdminNav();
  const row = navTabsFor(links, pathname);
  const active = useRef<HTMLAnchorElement>(null);
  // On a phone the strip scrolls; bring the current tab into view without
  // moving the page itself.
  useEffect(() => {
    const el = active.current;
    const strip = el?.parentElement;
    if (el && strip) strip.scrollLeft = el.offsetLeft - (strip.clientWidth - el.offsetWidth) / 2;
  }, [pathname]);
  if (!row) return null;
  const nav = t.nav as Record<string, string>;
  return (
    <nav
      aria-label={t.navFamilies.tabsLabel}
      data-testid="admin-section-tabs"
      className="no-print relative mb-6 flex gap-1 overflow-x-auto whitespace-nowrap border-b border-gray-200 dark:border-gray-800"
    >
      {row.members.map((l) => {
        const current = l.href === pathname;
        return (
          <Link
            key={l.href}
            ref={current ? active : undefined}
            href={l.href}
            aria-current={current ? 'page' : undefined}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
              current
                ? 'border-blue-600 text-blue-700 dark:text-blue-300'
                : 'border-transparent text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100'
            }`}
          >
            {nav[l.key] ?? l.key}
            <AdminNavBadge navKey={l.key} count={counts[l.key] ?? 0} inTab />
          </Link>
        );
      })}
    </nav>
  );
}
