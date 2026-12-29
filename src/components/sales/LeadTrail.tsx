'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { useT } from '@/i18n/client';

// Work through a filtered lead list one record after the other (#4273). The list
// page leaves its address and the order of its rows in THIS tab's
// sessionStorage; a lead opened from it offers the way back to the same filters
// and the lead before and after it. A lead that is not in the list, or a tab
// that never showed one, gets the plain link to the dashboard.
// Only ids and the list's own address are kept, under the viewer's id, and they
// grant nothing: every lead page checks who is asking.

const KEY = 'sales-lead-trail';

interface Trail {
  user: string;
  href: string;
  ids: string[];
}

function readTrail(userId: string, leadId: string): Trail | null {
  try {
    const trail = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Trail | null;
    return trail?.user === userId && trail.href.startsWith('/sales/leads') && trail.ids.includes(leadId) ? trail : null;
  } catch {
    return null;
  }
}

/** On the list: remember what it shows. Draws nothing. */
export function RememberLeadTrail({ userId, href, ids }: { userId: string; href: string; ids: string[] }) {
  const value = JSON.stringify({ user: userId, href, ids } satisfies Trail);
  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, value);
    } catch {
      // A browser without storage: the lead page keeps its plain back link.
    }
  }, [value]);
  return null;
}

const STEP = 'inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-sm text-gray-500 hover:bg-gray-100 hover:text-gray-800 dark:hover:bg-gray-800';

/** On the lead: back to where the viewer came from, and the neighbours in that list. */
export function LeadTrailNav({ userId, leadId, back }: { userId: string; leadId: string; back: string }) {
  const s = useT().sales.lead.trail;
  const [trail, setTrail] = useState<Trail | null>(null);
  useEffect(() => setTrail(readTrail(userId, leadId)), [userId, leadId]);

  const at = trail ? trail.ids.indexOf(leadId) : -1;
  const previous = trail?.ids[at - 1];
  const next = trail?.ids[at + 1];
  return (
    <div className="mb-4 flex min-h-9 flex-wrap items-center justify-between gap-2">
      <Link href={trail?.href ?? '/sales'} className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800" data-testid="sales-lead-back">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {trail ? s.list : back}
      </Link>
      {trail && trail.ids.length > 1 && (
        <nav aria-label={s.label} className="flex items-center gap-1" data-testid="sales-lead-trail">
          {previous && (
            <Link href={`/sales/leads/${previous}`} className={STEP} data-testid="sales-lead-previous">
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              {s.previous}
            </Link>
          )}
          <span className="px-1 text-xs text-gray-500">
            {s.position.replace('{n}', String(at + 1)).replace('{total}', String(trail.ids.length))}
          </span>
          {next && (
            <Link href={`/sales/leads/${next}`} className={STEP} data-testid="sales-lead-next">
              {s.next}
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
