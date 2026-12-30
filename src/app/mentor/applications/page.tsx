'use client';

import { useCallback, useEffect, useState } from 'react';
import { Inbox, Check, X } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { ApplyLinkBox } from '@/components/ApplyLinkBox';
import { PageLoading } from '@/components/ui/Skeleton';
import { apiFailure } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';
import { loadJson } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { ListCapNote } from '@/components/ui/ListCapNote';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { interpolate } from '@/lib/interpolate';
import { contentLang } from '@/lib/contentLanguage';

// The mentor's application inbox (#1188): public /apply submissions wait here
// as pending requests until the mentor accepts (relation starts) or declines
// (the applicant is told politely — never silence). Loading ≠ empty (#891).

interface PendingApplication {
  id: string;
  message: string | null;
  targetPosition: string | null;
  preferredField: string | null;
  createdAt: string;
  mentee: { id: string; fullName: string; university: string | null; department: string | null; city: string | null; skills: unknown };
}

const LIST_STEP = 50;

/** What the applicant is looking for, as they put it on the form. */
const wants = (r: PendingApplication) => [r.targetPosition, r.preferredField].filter(Boolean).join(' · ');

export default function MentorApplicationsPage() {
  const t = useT();
  const [requests, setRequests] = useState<PendingApplication[] | null>(null);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [limit, setLimit] = useState(LIST_STEP);
  const [hasMore, setHasMore] = useState(false);
  const confirm = useConfirm();

  const load = useCallback(() => {
    setLoadFailed(false);
    void loadJson<{ requests?: PendingApplication[]; hasMore?: boolean }>(`/api/mentor/applications?limit=${limit}`).then((got) => {
      if (got.state === 'failed') setLoadFailed(true);
      else {
        setRequests(got.state === 'ok' ? got.data.requests ?? [] : []);
        setHasMore(got.state === 'ok' && !!got.data.hasMore);
      }
    });
  }, [limit]);
  useEffect(() => {
    load();
  }, [load]);

  const decide = async (id: string, action: 'accept' | 'reject', name: string) => {
    if (action === 'reject' && !(await confirm({ message: interpolate(t.mentorApplications.rejectQuestion, { name }), confirmLabel: t.mentorApplications.reject, danger: true }))) return;
    setDeciding(id);
    setFlash(null);
    try {
      const res = await sendRequest('/api/mentor/applications', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId: id, action }),
      });
      if (res.ok) {
        setRequests((prev) => (prev ?? []).filter((r) => r.id !== id));
        setFlash(action === 'accept' ? t.mentorApplications.accepted : t.mentorApplications.rejected);
        // The one after the cut moves up.
        if (hasMore) load();
      } else {
        const d = await res.json().catch(() => ({}));
        setFlash(apiFailure(res, d, t));
      }
    } finally {
      setDeciding(null);
    }
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.mentorApplications.title}</h1>
        <p className="text-gray-500 mt-1">{t.mentorApplications.subtitle}</p>
      </div>

      {flash && <div role="status" className="mb-4 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-700">{flash}</div>}

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Inbox className="h-5 w-5 text-blue-600" />
            <CardTitle>{t.mentorApplications.pending}</CardTitle>
          </div>
        </CardHeader>
        {loadFailed && <LoadErrorLine onRetry={load} />}
        {requests === null ? (
          !loadFailed && <PageLoading label={t.common.loading} />
        ) : requests.length === 0 ? (
          <><EmptyState testId="mentor-applications" size="sm" icon={Inbox} title={t.mentorApplications.empty} /><ApplyLinkBox /></>
        ) : (
          <ul className="space-y-3">
            {requests.map((r) => (
              <li key={r.id} className="rounded-xl border border-gray-100 dark:border-gray-800 p-4" data-testid={`mentor-application-${r.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 dark:text-gray-100">
                      <PersonHoverCard personId={r.mentee.id} name={r.mentee.fullName} role="MENTEE" />
                    </p>
                    <p className="text-sm text-gray-500">
                      {[r.mentee.university, r.mentee.department, r.mentee.city].filter(Boolean).join(' · ')}
                    </p>
                    {Array.isArray(r.mentee.skills) && r.mentee.skills.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {(r.mentee.skills as string[]).slice(0, 8).map((s) => (
                          <span key={s} className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                            {s}
                          </span>
                        ))}
                      </div>
                    )}
                    {wants(r) && <p className="mt-1.5 text-sm text-gray-700 dark:text-gray-300">{wants(r)}</p>}
                    {/* What the applicant wrote on the form: it reached the server and no screen showed it. */}
                    {r.message && (
                      <p lang={contentLang(r.message)} className="mt-1.5 whitespace-pre-line break-words text-sm text-gray-700 dark:text-gray-300" data-testid={`application-message-${r.id}`}>
                        {r.message}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-gray-400"><RelativeTime date={r.createdAt} /></p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" loading={deciding === r.id} onClick={() => decide(r.id, 'accept', r.mentee.fullName)} data-testid={`application-accept-${r.id}`}>
                      <Check className="h-4 w-4" />
                      {t.mentorApplications.accept}
                    </Button>
                    <Button size="sm" variant="outline" loading={deciding === r.id} onClick={() => decide(r.id, 'reject', r.mentee.fullName)} data-testid={`application-reject-${r.id}`}>
                      <X className="h-4 w-4" />
                      {t.mentorApplications.reject}
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <ListCapNote hasMore={hasMore} limit={limit} step={LIST_STEP} onLimit={setLimit} />
      </Card>
    </div>
  );
}
