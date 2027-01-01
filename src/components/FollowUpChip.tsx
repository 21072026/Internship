'use client';

import { CalendarClock } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { useT, useLocale } from '@/i18n/client';
import { formatDate } from '@/lib/relativeTime';
import { isNextActionOverdue, isNextActionReminderDue } from '@/lib/nextActionRule';

/**
 * "Due today" / "Overdue" for a stored follow-up date, by the same UTC-day rule
 * the reminder and the attention queue use (lib/nextActionRule.ts) — so the
 * chip here can never disagree with the bell or the queue.
 */
export function FollowUpStatus({ at, className }: { at: string | null | undefined; className?: string }) {
  const t = useT();
  if (!at) return null;
  const date = new Date(at);
  const now = Date.now();
  if (isNextActionOverdue(date, now)) {
    return <Badge variant="danger" className={className} data-testid="follow-up-status">{t.followUp.overdue}</Badge>;
  }
  if (isNextActionReminderDue({ nextActionAt: date, nextActionRemindedAt: null }, now)) {
    return <Badge variant="warning" className={className} data-testid="follow-up-status">{t.followUp.dueToday}</Badge>;
  }
  return null;
}

/** A compact read-only "Follow-up 03/12/2026" line for board cards. */
export function FollowUpChip({ at }: { at: string | null | undefined }) {
  const t = useT();
  const locale = useLocale();
  if (!at) return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400" title={t.boardLegend.followUp} data-testid="follow-up-chip">
      <CalendarClock className="h-3 w-3" />
      {t.followUp.chip.replace('{date}', formatDate(at, locale, { timeZone: 'UTC' }))}
      <FollowUpStatus at={at} className="text-[10px]" />
    </span>
  );
}
