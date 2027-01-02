'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useT } from '@/i18n/client';
import { Badge } from '@/components/ui/Badge';
import { FilterChips } from '@/components/ui/FilterChips';
import { ListPager } from '@/components/ui/ListPager';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useMailText } from '@/hooks/useMailText';
import { loadJson } from '@/lib/loadJson';
import { personHref } from '@/lib/personHref';
import { useLatestRequest } from '@/lib/useLatestRequest';

interface Send {
  id: string;
  email: string;
  locale: string;
  status: 'SENT' | 'QUEUED' | 'DEFERRED' | 'FAILED' | 'SKIPPED';
  error: string | null;
  user: { id: string; fullName: string; role: string } | null;
}
interface Answer { sends: Send[]; total: number; notReached: number; pageSize: number }

/** Who got one issue of the newsletter, and why somebody did not. */
export function NewsletterRecipients({ id }: { id: string }) {
  const t = useT();
  const n = t.newsletter;
  const mailText = useMailText();
  const [reached, setReached] = useState<'' | '0'>('');
  const [page, setPage] = useState(1);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [failed, setFailed] = useState(false);
  const begin = useLatestRequest();

  const load = useCallback(async () => {
    const isLatest = begin();
    const got = await loadJson<Answer>(`/api/admin/newsletters/${id}?page=${page}${reached ? `&reached=${reached}` : ''}`);
    if (!isLatest()) return;
    setFailed(got.state !== 'ok');
    if (got.state === 'ok') setAnswer(got.data);
  }, [id, page, reached, begin]);
  useEffect(() => { void load(); }, [load]);

  if (failed) return <LoadErrorLine onRetry={() => void load()} />;
  if (!answer) return <SkeletonRows rows={2} />;
  return (
    <div className="mt-3 rounded-lg border border-gray-200 p-3 dark:border-gray-700" data-testid={`newsletter-recipients-${id}`}>
      {answer.notReached > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          <FilterChips
            testId="newsletter-reached"
            options={[{ value: '', label: t.common.all }, { value: '0', label: n.notReached, count: answer.notReached }]}
            value={reached}
            onChange={(v) => { setReached(v); setPage(1); }}
          />
        </div>
      )}
      {answer.sends.length === 0 ? <p className="text-sm text-gray-500 dark:text-gray-400">{n.recipientsNone}</p> : (
        <ul className="divide-y divide-gray-100 dark:divide-gray-800">
          {answer.sends.map((s) => {
            const lost = s.status === 'FAILED' || s.status === 'SKIPPED';
            const href = s.user && personHref('ADMIN', s.user);
            return (
              <li key={s.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-1.5 text-sm">
                <span className="min-w-0 break-words text-gray-900 dark:text-gray-100">
                  {s.user ? (href ? <Link href={href} className="text-blue-700 hover:underline dark:text-blue-300">{s.user.fullName}</Link> : s.user.fullName) : null}
                  <span className="ml-2 break-all text-xs text-gray-500 dark:text-gray-400">{s.email}</span>
                </span>
                <Badge variant={s.status === 'SENT' ? 'success' : s.status === 'FAILED' ? 'danger' : 'default'}>{n.sendStatus[s.status]}</Badge>
                {lost && <span className="text-xs text-gray-600 dark:text-gray-400">{mailText.reason(s.error) ?? (s.status === 'SKIPPED' ? n.skippedWhy : null)}</span>}
              </li>
            );
          })}
        </ul>
      )}
      <ListPager page={page} pageSize={answer.pageSize} total={answer.total} onPage={setPage} testId="newsletter-recipients-pager" />
    </div>
  );
}
