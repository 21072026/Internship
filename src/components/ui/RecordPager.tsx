'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { useT } from '@/i18n/client';
import { useAdminTier } from '@/lib/adminTierClient';
import { pageClosedForTier } from '@/lib/navLinks';
import { interpolate } from '@/lib/interpolate';
import { placeInWalk, readWalk, type ListWalk } from '@/lib/listWalk';

/**
 * The line above a record: back to its list, filters kept, and the arrows to the
 * rows before and after it. Opened from anywhere else it is the plain back link.
 * The arrows replace the address, so the browser's Back still leads to the list.
 */
export function RecordPager({ list, id, label }: { list: string; id?: string; label: string }) {
  const t = useT();
  const tier = useAdminTier();
  const [walk, setWalk] = useState<ListWalk | null>(null);
  useEffect(() => setWalk(readWalk(list)), [list]);

  const place = id ? placeInWalk(walk, id) : null;
  // A narrower admin tier may open the record while its list is closed to it.
  if (pageClosedForTier(list, tier)) return null;
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <Link
        href={place && walk ? walk.href : list}
        className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
        data-testid="record-back"
      >
        <ArrowLeft className="h-4 w-4" />
        {label}
      </Link>
      {place && place.total > 1 && (
        <nav className="flex items-center gap-1 text-sm text-gray-500 dark:text-gray-400" aria-label={t.common.inList} data-testid="record-pager">
          <Step href={place.prev && `${list}/${place.prev}`} label={t.common.prevInList} testId="record-prev"><ChevronLeft className="h-4 w-4" /></Step>
          <span className="tabular-nums" title={interpolate(t.common.placeInList, { n: place.n, total: place.total })}>{place.n} / {place.total}</span>
          <Step href={place.next && `${list}/${place.next}`} label={t.common.nextInList} testId="record-next"><ChevronRight className="h-4 w-4" /></Step>
        </nav>
      )}
    </div>
  );
}

function Step({ href, label, testId, children }: { href: string | null; label: string; testId: string; children: React.ReactNode }) {
  const box = 'inline-flex h-8 w-8 items-center justify-center rounded-lg';
  if (!href) return <span className={`${box} opacity-40`} aria-hidden="true">{children}</span>;
  return (
    <Link href={href} replace aria-label={label} title={label} data-testid={testId} className={`${box} hover:bg-gray-100 dark:hover:bg-gray-800`}>
      {children}
    </Link>
  );
}
