'use client';

import { useT } from '@/i18n/client';
import type { CallDetails } from '@/lib/callDetails';

/** "Outgoing · 12 min" beside a logged call (#4162); nothing when neither was noted. */
export function CallDetailsLine({ row }: { row: CallDetails }) {
  const l = useT().logInteraction;
  const parts = [
    row.callDirection === 'IN' || row.callDirection === 'OUT' ? l.callDirections[row.callDirection] : null,
    row.callMinutes ? l.callLength.replace('{n}', String(row.callMinutes)) : null,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <span className="shrink-0 text-xs text-gray-600 dark:text-gray-400" data-testid="call-details">
      {parts.join(' · ')}
    </span>
  );
}
