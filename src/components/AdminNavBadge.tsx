'use client';

import { useT } from '@/i18n/client';
import { OutboxBadge } from '@/components/outbox/OutboxBadge';

const RED = 'bg-red-600 dark:!bg-red-600';
const AMBER = 'bg-amber-700 dark:!bg-amber-700';

/** The open-work badge of one admin nav key, on its sidebar row and on its tab. */
export function AdminNavBadge({ navKey, count, inTab = false }: { navKey: string; count: number; inTab?: boolean }) {
  const t = useT();
  if (!(count > 0)) return null;
  if (navKey === 'outbox') return <OutboxBadge count={count} />;
  const badge =
    navKey === 'mentorApplications'
      ? { testId: 'mentor-applications-badge', text: t.mentorApplicationsAdmin.pendingBadge, tone: RED }
      : navKey === 'hiring'
        ? { testId: 'admin-hiring-badge', text: t.hiringDesk.actionableBadge, tone: RED }
        : navKey === 'offers'
          ? { testId: 'admin-offers-badge', text: t.offersAdmin.outstandingBadge, tone: AMBER }
          : null;
  if (!badge) return null;
  const label = badge.text.replace('{count}', String(count));
  return (
    <span
      data-testid={inTab ? `${badge.testId}-tab` : badge.testId}
      title={label}
      aria-label={label}
      className={`min-w-[18px] h-[18px] px-1 rounded-full text-white text-[10px] font-bold flex items-center justify-center dark:!text-white ${badge.tone}`}
    >
      {count > 9 ? '9+' : count}
    </span>
  );
}
