import Link from 'next/link';
import { Inbox } from 'lucide-react';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { fillTemplate } from '@/components/ui/fillTemplate';
import type { Dictionary } from '@/i18n/dictionaries';

/** "Somebody asked and nobody answered", at the top of the dashboard. */
export function WaitingInquiries({ t, count, oldest }: { t: Dictionary['dashboard']; count: number; oldest: Date }) {
  return (
    <Link
      href="/admin/company-inquiries"
      data-testid="dashboard-waiting-requests"
      className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 hover:border-amber-400"
    >
      <Inbox className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        {fillTemplate(t.waitingRequests, { n: String(count), when: <RelativeTime date={oldest} /> })}
      </span>
      <span className="font-semibold underline">{t.waitingRequestsCta}</span>
    </Link>
  );
}
