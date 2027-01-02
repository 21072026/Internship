'use client';

import Link from 'next/link';
import { Badge } from '@/components/ui/Badge';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { useShortList } from '@/components/ui/ShortList';
import { useLocale, useT } from '@/i18n/client';
import { interpolate } from '@/lib/interpolate';
import { formatDate } from '@/lib/relativeTime';
import { usePanelData } from '@/lib/usePanelData';

interface PersonSession {
  id: string;
  title: string;
  startsAt: string;
  durationMinutes: number;
  state: 'REGISTERED' | 'WAITLISTED' | 'CANCELLED';
  attendance: string | null;
}

const VARIANT: Record<string, 'success' | 'danger' | 'default'> = { ATTENDED: 'success', NO_SHOW: 'danger' };

/** The group sessions one person signed up for, and whether they came. Nothing for somebody who never did. */
export function PersonGroupSessions({ userId, board }: { userId: string; board: '/admin/events' | '/mentor/events' }) {
  const g = useT().groupEvents;
  const locale = useLocale();
  const { data, failed, reload } = usePanelData<{ sessions: PersonSession[] }>(`/api/users/${userId}/group-sessions`);
  const sessions = data?.sessions ?? [];
  const list = useShortList(sessions, 5, 'person-sessions-all');
  if (failed) return <LoadErrorCard onRetry={reload} title={g.title} testId="person-sessions-failed" />;
  if (sessions.length === 0) return null;
  const over = sessions.filter((s) => s.state !== 'WAITLISTED' && new Date(s.startsAt).getTime() + s.durationMinutes * 60_000 <= Date.now());
  return (
    <Card data-testid="person-sessions">
      <CardHeader><CardTitle>{g.title}</CardTitle></CardHeader>
      {over.length > 0 && <p className="mb-2 text-sm text-gray-500">{interpolate(g.cameTo, { n: over.filter((s) => s.attendance === 'ATTENDED').length, all: over.length })}</p>}
      <ul className="divide-y divide-gray-100 dark:divide-gray-800">
        {list.shown.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" data-testid={`person-session-${s.id}`}>
            <span className="min-w-0">
              <Link href={`${board}?event=${s.id}`} className="text-blue-600 hover:underline">{s.title}</Link>{' '}
              <span className="text-gray-500">{formatDate(s.startsAt, locale)}</span>
            </span>
            {s.attendance
              ? <Badge variant={VARIANT[s.attendance] ?? 'default'}>{g.attendance[s.attendance as keyof typeof g.attendance] ?? s.attendance}</Badge>
              : <span className="text-gray-500">{over.includes(s) ? g.attendance.none : g.state[s.state as keyof typeof g.state]}</span>}
          </li>
        ))}
      </ul>
      {list.more}
    </Card>
  );
}
