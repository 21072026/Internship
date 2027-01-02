'use client';

import { useLocale, useT } from '@/i18n/client';
import { formatTime } from '@/lib/relativeTime';
import { usePanelData } from '@/lib/usePanelData';

interface PlannedSend {
  id: string;
  kind: 'announcement' | 'newsletter' | 'email';
  title: string;
  at: string;
  people: number | null;
}

/**
 * Under a "send at" field: what else is planned for the day it names, so that
 * people do not get three messages on one day. Said, not refused. `exceptId` is
 * the record being edited.
 */
export function PlannedThatDay({ at, exceptId }: { at: string; exceptId?: string | null }) {
  const t = useT();
  const locale = useLocale();
  // The day on the sender's own calendar; a change of hour asks nothing again.
  const day = new Date(`${at.slice(0, 10)}T00:00`);
  const valid = at.length >= 16 && !Number.isNaN(day.getTime());
  const next = new Date(day);
  next.setDate(next.getDate() + 1);
  const { data } = usePanelData<{ planned: PlannedSend[] }>(
    valid ? `/api/admin/planned-sends?from=${day.toISOString()}&to=${next.toISOString()}` : null,
  );
  const others = valid ? (data?.planned ?? []).filter((p) => p.id !== exceptId) : [];
  const p = t.plannedThatDay;
  return (
    <div role="status" data-testid="planned-that-day" className="text-xs text-amber-700 dark:text-amber-300">
      {others.length > 0 && (
        <>
          <p className="mt-1">{p.title}</p>
          <ul className="list-disc pl-4">
            {others.map((o) => (
              <li key={o.id} className="break-words">
                {formatTime(o.at, locale)} · {p[o.kind]}: {o.title}
                {o.people !== null && ` (${p.people.replace('{n}', String(o.people))})`}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
