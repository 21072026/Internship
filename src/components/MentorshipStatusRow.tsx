import { StatusBadge } from '@/components/ui/Badge';
import { RelationLifecycleBadge } from '@/components/ui/RelationLifecycleBadge';
import { RelativeTime } from '@/components/ui/RelativeTime';
import type { Locale } from '@/i18n/config';
import { formatDate } from '@/lib/relativeTime';

/** The first line of the mentee's "my mentorship" card: its state, and since when. */
export function MentorshipStatusRow({ relation, isArchived, labels, locale }: {
  relation: { status: string; lifecycleState: string | null; endReasonCode: string | null; startDate: Date; completedAt: Date | null };
  isArchived: boolean;
  labels: { since: string; completedOn: string };
  locale: Locale;
}) {
  return (
    <div className="flex items-center justify-between">
      <StatusBadge status={relation.status} />
      {/* Paused / ended early / re-matched … (#1774); live pairs say Active already. */}
      <RelationLifecycleBadge relation={relation} hideLive />
      {/* "Completed" is the moment it ended, so it reads as a distance;
          "Since" is the mentorship's start date and stays a date. */}
      <span className="text-xs text-gray-400">
        {isArchived && relation.completedAt ? (
          <>
            {labels.completedOn} <RelativeTime date={relation.completedAt} />
          </>
        ) : (
          `${labels.since} ${formatDate(relation.startDate, locale)}`
        )}
      </span>
    </div>
  );
}
