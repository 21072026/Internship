'use client';

import { useT } from '@/i18n/client';
import { OutboxBadge } from '@/components/outbox/OutboxBadge';

const RED = 'bg-red-600 dark:!bg-red-600';
const AMBER = 'bg-amber-700 dark:!bg-amber-700';

type BadgeText = 'mentorApplications' | 'hiring' | 'offers' | 'companyInquiries' | 'support';

const BADGES: Record<string, { testId: string; text: BadgeText; tone: string } | undefined> = {
  mentorApplications: { testId: 'mentor-applications-badge', text: 'mentorApplications', tone: RED },
  hiring: { testId: 'admin-hiring-badge', text: 'hiring', tone: RED },
  companyInquiries: { testId: 'admin-inquiries-badge', text: 'companyInquiries', tone: RED },
  support: { testId: 'admin-support-badge', text: 'support', tone: RED },
  offers: { testId: 'admin-offers-badge', text: 'offers', tone: AMBER },
};

/** The open-work badge of one admin nav key, on its sidebar row and on its tab. */
export function AdminNavBadge({ navKey, count, inTab = false }: { navKey: string; count: number; inTab?: boolean }) {
  const t = useT();
  if (!(count > 0)) return null;
  if (navKey === 'outbox') return <OutboxBadge count={count} />;
  const badge = BADGES[navKey];
  if (!badge) return null;
  const label = t.navBadges[badge.text].replace('{count}', String(count));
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
