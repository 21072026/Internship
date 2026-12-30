'use client';

import { SearchX } from 'lucide-react';
import { EmptyState } from './EmptyState';
import { useT } from '@/i18n/client';

/**
 * "Your filters match nothing" — never the same screen as "there is nothing
 * here yet" (#4530), which invites the reader to create a first row they may
 * already have. `onClear` drops every search and filter of the list; leave it
 * out when nothing is set that it could drop (an empty tab).
 */
export function NoMatches({ onClear }: { onClear?: () => void }) {
  const t = useT();
  return (
    <EmptyState
      testId="no-matches"
      size="sm"
      icon={SearchX}
      title={t.common.noMatches}
      action={onClear && { label: t.common.clearFilters, onClick: onClear }}
    />
  );
}
