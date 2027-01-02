'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { FilterChips } from '@/components/ui/FilterChips';
import { useLongList } from '@/components/ui/ShortList';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { useLocale, useT } from '@/i18n/client';
import { intlLocaleFor } from '@/lib/intlLocale';
import { formatDay } from '@/lib/relativeTime';
import { AvailabilityEditor } from '@/components/availability/AvailabilityEditor';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { interpolate } from '@/lib/interpolate';
import { withoutHours, type MentorHours } from '@/lib/mentorHours';
import { loadJson } from '@/lib/loadJson';

interface MentorOption extends MentorHours { id: string; fullName: string }

// A mentor's hours, run by the admin without impersonating them (#2005). No
// new API: the picker is the org's active mentors, and the editor calls the
// same endpoints the mentor's own page does with `mentorId`, which already
// accept an ADMIN for a mentor of their own organization — another org's
// mentor answers 404, exactly as before.
export default function AdminAvailabilityPage() {
  const t = useT();
  const a = t.adminAvailability;
  const locale = useLocale();
  const [mentors, setMentors] = useState<MentorOption[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [mentorId, setMentorId] = useState('');
  const [show, setShow] = useState<'' | 'without'>('');

  const load = useCallback(async () => {
    setFailed(false);
    const got = await loadJson<{ users?: MentorOption[] }>('/api/users?view=hours&status=active');
    if (got.state !== 'ok') { setFailed(true); return; }
    const list = (got.data.users ?? []).sort((x, y) => x.fullName.localeCompare(y.fullName));
    setMentors(list);
    // A deep link (?mentorId=) opens on that mentor when they are in the list.
    const wanted = new URLSearchParams(window.location.search).get('mentorId');
    if (wanted && list.some((m) => m.id === wanted)) setMentorId(wanted);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const pick = (id: string) => {
    setMentorId(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('mentorId', id);
    else url.searchParams.delete('mentorId');
    window.history.replaceState(null, '', url);
    // Back to the overview: the hours may have just been changed.
    if (!id) void load();
  };

  const without = (mentors ?? []).filter(withoutHours);
  const { shown, more } = useLongList(show ? without : mentors ?? [], { testId: 'mentor-hours-more' });
  const hours = (m: MentorOption) =>
    m.weeklyMinutes > 0 ? interpolate(a.weekly, { n: new Intl.NumberFormat(intlLocaleFor(locale), { maximumFractionDigits: 1 }).format(m.weeklyMinutes / 60) }) : m.dated ? a.datedOnly : a.none;

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{a.adminTitle}</h1>
        <p className="text-gray-500 mt-1">{a.adminSubtitle}</p>
      </div>

      <Card className="mb-6 max-w-md">
        {failed ? (
          <LoadErrorLine onRetry={() => void load()} />
        ) : mentors && mentors.length === 0 ? (
          <p data-testid="admin-availability-no-mentors" className="text-sm text-gray-500">{a.noMentors}</p>
        ) : (
          <SearchSelect
            label={a.pickMentor}
            value={mentorId}
            onChange={pick}
            disabled={!mentors}
            testId="admin-availability-mentor"
            options={[{ value: '', label: a.pickMentorPlaceholder }, ...(mentors ?? []).map((m) => ({ value: m.id, label: m.fullName }))]}
          />
        )}
        {mentorId && (
          <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => pick('')} data-testid="mentor-hours-back">
            <ArrowLeft className="h-4 w-4" aria-hidden /> {a.back}
          </Button>
        )}
      </Card>

      {mentorId ? (
        // Keyed by the mentor, so switching starts from a clean form instead of
        // carrying one mentor's half-typed slot over to the next.
        <AvailabilityEditor key={mentorId} mentorId={mentorId} />
      ) : (
        mentors && mentors.length > 0 && (
          <Card className="max-w-3xl">
            <CardHeader>
              <CardTitle>{a.overview}</CardTitle>
              <CardDescription>{a.overviewHint}</CardDescription>
            </CardHeader>
            <div className="mb-3 flex flex-wrap gap-2">
              <FilterChips
                testId="mentor-hours"
                value={show}
                onChange={setShow}
                options={[{ value: '', label: a.all, count: mentors.length }, { value: 'without', label: a.without, count: without.length }]}
              />
            </div>
            {shown.length === 0 && <p className="text-sm text-gray-500">{a.noneWithout}</p>}
            <ul className="divide-y divide-gray-100 dark:divide-gray-800" data-testid="mentor-hours-list">
              {shown.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm" data-testid={`mentor-hours-${m.id}`}>
                  <button type="button" onClick={() => pick(m.id)} className="text-left font-medium text-blue-600 hover:underline dark:text-blue-400">{m.fullName}</button>
                  <span className="flex flex-wrap items-center gap-2">
                    {m.awayUntil && <Badge variant="warning">{interpolate(a.away, { date: formatDay(m.awayUntil, locale) })}</Badge>}
                    <span className={withoutHours(m) ? 'text-amber-700 dark:text-amber-400' : 'text-gray-600 dark:text-gray-300'}>{hours(m)}</span>
                  </span>
                </li>
              ))}
            </ul>
            {more}
          </Card>
        )
      )}
    </div>
  );
}
