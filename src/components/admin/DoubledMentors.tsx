'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { useT } from '@/i18n/client';
import { usePanelData } from '@/lib/usePanelData';
import { interpolate } from '@/lib/interpolate';

interface Report {
  offendingMentees: number;
  groups: { menteeId: string; menteeName: string; relations: { id: string; mentorName: string }[] }[];
}

const SHOWN = 5;

/**
 * Mentees who hold more than one ACTIVE mentorship (docs/one-active-mentor.md).
 * Every write path refuses to make one, so this is about older rows; which of
 * the mentors is the real one is a person's decision, hence links and no button.
 * Nothing to say renders nothing. `rows` is the list below: when it changes
 * after somebody ended a mentorship, the panel asks again.
 */
export function DoubledMentors({ rows }: { rows: unknown }) {
  const t = useT();
  const { data, reload } = usePanelData<Report>('/api/admin/relation-integrity');
  const shown = useRef(false);
  shown.current = !!data?.groups.length;
  const again = useRef(reload);
  again.current = reload;
  useEffect(() => {
    if (shown.current) again.current();
  }, [rows]);

  if (!data?.groups.length) return null;
  const more = data.offendingMentees - SHOWN;
  return (
    <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200" data-testid="doubled-mentors">
      <p className="flex items-center gap-2 font-medium">
        <AlertTriangle className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
        {t.mentorships.doubledTitle}
      </p>
      <p className="mt-1">{t.mentorships.doubledHint}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {data.groups.slice(0, SHOWN).map((g) => (
          <li key={g.menteeId}>
            <Link href={`/admin/mentorship?${new URLSearchParams({ status: 'ACTIVE', search: g.menteeName })}`} className="font-medium underline">
              {g.menteeName}
            </Link>
            : {g.relations.map((r) => r.mentorName).join(', ')}
          </li>
        ))}
      </ul>
      {more > 0 && <p className="mt-1">{interpolate(t.mentorships.doubledMore, { n: more })}</p>}
    </div>
  );
}
