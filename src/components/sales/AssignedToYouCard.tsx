import Link from 'next/link';
import { UserRoundPlus } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { getServerDictionary } from '@/i18n/server';
import { formatDate } from '@/lib/relativeTime';
import { assignedToYou } from '@/lib/assignedToYou';
import type { TenantWhere } from '@/lib/tenantFilter';

// "Assigned to you" (#3874, src/lib/assignedToYou.ts): what came to the rep from
// someone else and has not been opened yet. On the sales home it is the first
// card, above "Today" and the records; on the board a one-line strip above the
// columns. Renders nothing when there is nothing new.

export async function AssignedToYouCard({
  viewerId,
  tenant,
  variant = 'card',
  impersonating = false,
}: {
  viewerId: string;
  tenant: TenantWhere;
  variant?: 'card' | 'strip';
  /** An admin viewing as the rep: opening a record does not clear it for the rep (#3894). */
  impersonating?: boolean;
}) {
  const { items, total } = await assignedToYou(viewerId, tenant);
  if (items.length === 0) return null;
  const { t, locale } = await getServerDictionary();
  const a = t.assignedToYou;
  const from = (name: string | null) => (name ? a.from.replace('{name}', () => name) : a.fromSomeone);

  if (variant === 'strip') {
    return (
      <div
        className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 shadow-sm dark:border-amber-600/60 dark:bg-amber-900/30 dark:!text-amber-50"
        data-testid="assigned-to-you-strip"
      >
        <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-amber-500 px-1.5 text-xs font-bold text-white dark:bg-amber-400 dark:!text-amber-950" aria-hidden="true">{total}</span>
        <span className="font-semibold">{a.strip.replace('{n}', String(total))}</span>
        {items.map((i, n) => (
          <span key={i.relationId}>
            <Link href={`/sales/leads/${i.relationId}`} className="underline hover:no-underline" data-testid={`assigned-to-you-strip-${i.relationId}`}>
              {i.leadName}
            </Link>
            {n < items.length - 1 ? ',' : ''}
          </span>
        ))}
        {total > items.length && <span>· {a.more.replace('{n}', String(total - items.length))}</span>}
        {impersonating && (
          <span className="basis-full text-xs opacity-80" data-testid="assigned-to-you-impersonating">
            {a.hintImpersonating}
          </span>
        )}
      </div>
    );
  }

  const rowClass =
    'flex min-h-11 items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-amber-100/70 dark:hover:bg-amber-900/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500';
  // Made to stand out on the sales home (#4048): new work from someone else is the
  // first thing to see — an amber card with the count beside the title.
  return (
    <Card className="mb-8 border-amber-300 bg-amber-50/70 ring-1 ring-amber-200 dark:border-amber-600/60 dark:bg-amber-900/20 dark:ring-amber-700/40" data-testid="assigned-to-you">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-500 text-white dark:bg-amber-400 dark:!text-amber-950" aria-hidden="true">
            <UserRoundPlus className="h-4 w-4" />
          </span>
          {a.title}
          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-amber-500 px-2 text-xs font-bold text-white dark:bg-amber-400 dark:!text-amber-950" data-testid="assigned-to-you-count">{total}</span>
        </CardTitle>
        <p className="text-sm text-gray-500 dark:text-gray-400" data-testid={impersonating ? 'assigned-to-you-impersonating' : undefined}>
          {impersonating ? a.hintImpersonating : a.hint}
        </p>
      </CardHeader>
      <ul className="divide-y divide-amber-200/70 dark:divide-amber-800/40">
        {items.map((i) => {
          const step = [i.nextActionAt ? formatDate(i.nextActionAt, locale, { timeZone: 'UTC' }) : null, i.nextActionNote].filter(Boolean).join(' — ');
          return (
            <li key={i.relationId}>
              <Link href={`/sales/leads/${i.relationId}`} className={rowClass} data-testid={`assigned-to-you-${i.relationId}`}>
                <UserRoundPlus className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-gray-800 dark:text-gray-100">
                    {i.leadName}
                    {i.companyName && <span className="font-normal text-gray-500 dark:text-gray-400"> · {i.companyName}</span>}
                  </span>
                  <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{step || a.noStep}</span>
                </span>
                <span className="shrink-0 text-right text-xs text-gray-500 dark:text-gray-400">
                  <span className="block">{from(i.fromName)}</span>
                  <RelativeTime date={i.assignedAt.toISOString()} className="block" />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {total > items.length && (
        <p className="mt-2 px-2 text-xs text-gray-500 dark:text-gray-400" data-testid="assigned-to-you-more">
          {a.more.replace('{n}', String(total - items.length))}
        </p>
      )}
    </Card>
  );
}
