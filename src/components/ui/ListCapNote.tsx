'use client';

import { useT } from '@/i18n/client';
import { interpolate } from '@/lib/interpolate';
import { LIST_LIMIT_MAX } from '@/lib/listLimit';
import { Button } from './Button';

/** Under a list that was cut (src/lib/listLimit.ts): says so and offers more rows. */
export function ListCapNote({ hasMore, limit, step = limit, onLimit }: {
  hasMore: boolean;
  limit: number;
  /** The list's own size: how many more rows one press adds. */
  step?: number;
  /** Left out where the list has a fixed size: the line then only says so. */
  onLimit?: (limit: number) => void;
}) {
  const t = useT();
  if (!hasMore) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-gray-600 dark:text-gray-400" data-testid="list-cap-note">
      <span>{interpolate(t.common.listCapped, { count: String(limit) })}</span>
      {onLimit && limit < LIST_LIMIT_MAX && (
        <Button type="button" variant="outline" size="sm" onClick={() => onLimit(Math.min(limit + step, LIST_LIMIT_MAX))} data-testid="list-cap-more">
          {t.common.listCappedMore}
        </Button>
      )}
    </div>
  );
}
