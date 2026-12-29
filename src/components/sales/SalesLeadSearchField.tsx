'use client';

import { Search } from 'lucide-react';
import { resultCountMessage, useFilterAnnouncement } from '@/hooks/useFilterAnnouncement';
import { useT } from '@/i18n/client';

/**
 * The search box of the lead list and of the account list. The list itself is rendered on the server, and a
 * view, stage or search changes it without moving focus, so the box that filters
 * it also speaks how many rows are left (WCAG 4.1.3).
 */
export function SalesLeadSearchField({ defaultValue, label, total, filtered, testId = 'sales-leads-search' }: { defaultValue: string; label: string; total: number; filtered: boolean; testId?: string }) {
  const t = useT();
  useFilterAnnouncement(filtered ? resultCountMessage(t.a11y, total) : null);
  return (
    <div className="relative w-full sm:w-72">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden="true" />
      <input
        type="search"
        name="q"
        defaultValue={defaultValue}
        aria-label={label}
        placeholder={label}
        data-testid={testId}
        className="min-h-11 w-full rounded-lg border border-gray-300 py-1.5 pl-9 pr-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
      />
    </div>
  );
}
