'use client';

import { SearchX } from 'lucide-react';
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { useT } from '@/i18n/client';

/**
 * "Your filters match nothing" — never the same screen as "there is nothing
 * here yet" (#4530), which invites the reader to create a first row they may
 * already have. `onClear` drops every search and filter of the list; leave it
 * out when nothing is set that it could drop (an empty tab).
 *
 * `elsewhere`: a list that opens on one of its tabs (active, new …) names the
 * tabs where the same search does find something; a tab without a match is left out.
 */
export function NoMatches({ onClear, elsewhere = [] }: {
  onClear?: () => void;
  elsewhere?: { key: string; label: string; count: number; onOpen: () => void }[];
}) {
  const t = useT();
  const found = elsewhere.filter((e) => e.count > 0);
  return (
    <>
      <EmptyState
        testId="no-matches"
        size="sm"
        icon={SearchX}
        title={t.common.noMatches}
        className={found.length > 0 ? 'pb-3' : undefined}
        action={onClear && { label: t.common.clearFilters, onClick: onClear }}
      />
      {found.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2 px-4 pb-8 text-sm text-gray-600" data-testid="matches-elsewhere">
          <span>{t.common.matchesElsewhere}</span>
          {found.map((e) => (
            <Button key={e.key} type="button" size="sm" variant="outline" onClick={e.onOpen} data-testid={`matches-elsewhere-${e.key.toLowerCase()}`}>
              {e.label} ({e.count})
            </Button>
          ))}
        </div>
      )}
    </>
  );
}
