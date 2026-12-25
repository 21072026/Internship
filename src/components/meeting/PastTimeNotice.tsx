'use client';

import { useT } from '@/i18n/client';
import { isPastTime } from '@/lib/pastTime';

/**
 * Said, not refused (#4188): an organiser may mean a meeting that has already
 * taken place, but the usual cause is a wrong date, and the invitation goes out.
 */
export function PastTimeNotice({ at }: { at: string }) {
  const t = useT();
  if (!isPastTime(at)) return null;
  return (
    <p role="status" data-testid="past-time-notice" className="text-sm text-amber-700 dark:text-amber-300">
      {t.apiErrors.pastInvite}
    </p>
  );
}
