'use client';

// The panels you are on, plus (for an admin or a mentor running a round) the
// form that convenes a new one (#824).

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Users } from 'lucide-react';
import { useT } from '@/i18n/client';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { loadJson, type LoadState } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { ListCapNote } from '@/components/ui/ListCapNote';
import { FilterChips } from '@/components/ui/FilterChips';
import { NoMatches } from '@/components/ui/NoMatches';
import { useListState } from '@/lib/useListState';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { knownValue } from '@/lib/listUrlState';

interface PanelRow {
  id: string;
  title: string | null;
  subjectName: string | null;
  blind: boolean;
  blindLabel: string | null;
  scheduledAt: string | null;
  closedAt: string | null;
  outcome: string | null;
  toDecide: boolean;
  createdAt: string;
  memberCount: number;
  submittedCount: number;
  complete: boolean;
  mine: boolean;
  iSubmitted: boolean;
}

type PanelCounts = { TO_SCORE: number; TO_DECIDE?: number };

const PANEL_STEP = 100;
const STATUSES = ['', 'TO_SCORE', 'TO_DECIDE'] as const;

export default function InterviewsPage() {
  const t = useT();
  const [panels, setPanels] = useState<PanelRow[]>([]);
  const { values, set } = useListState({ status: '' });
  const status = knownValue(values.status, STATUSES, '');
  const [counts, setCounts] = useState<PanelCounts>({ TO_SCORE: 0 });
  const beginRequest = useLatestRequest();
  const [limit, setLimit] = useState(PANEL_STEP);
  const [hasMore, setHasMore] = useState(false);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [candidates, setCandidates] = useState<{ id: string; fullName: string }[]>([]);
  const [interviewers, setInterviewers] = useState<{ id: string; fullName: string }[]>([]);
  const [peopleFailed, setPeopleFailed] = useState(false);
  const [subjectId, setSubjectId] = useState('');
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const [title, setTitle] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const isLatest = beginRequest();
    const got = await loadJson<{ panels?: PanelRow[]; hasMore?: boolean; counts?: PanelCounts }>(`/api/interview-panels?limit=${limit}${status ? `&status=${status}` : ''}`);
    if (!isLatest()) return;
    if (got.state === 'ok') {
      setPanels(got.data.panels ?? []);
      setHasMore(!!got.data.hasMore);
      if (got.data.counts) setCounts(got.data.counts);
    }
    setLoadState(got.state === 'failed' ? 'failed' : 'ready');
  }, [limit, status, beginRequest]);
  useEffect(() => {
    load();
  }, [load]);

  const loadPeople = useCallback(async () => {
    const got = await loadJson<{ users?: { id: string; fullName: string; role: string }[] }>('/api/users?view=picker&roles=ADMIN,MENTOR,MENTEE');
    setPeopleFailed(got.state === 'failed');
    if (got.state !== 'ok') return;
    const users = got.data.users ?? [];
    setCandidates(users.filter((u) => u.role === 'MENTEE'));
    setInterviewers(users.filter((u) => u.role === 'MENTOR' || u.role === 'ADMIN'));
  }, []);
  useEffect(() => { void loadPeople(); }, [loadPeople]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const interviewerIds = Object.keys(chosen).filter((k) => chosen[k]);
      const res = await fetch('/api/interview-panels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subjectId,
          interviewerIds,
          title: title.trim() || undefined,
          scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : undefined,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new ShownError(apiFailure(res, body, t));
      setSubjectId('');
      setChosen({});
      setTitle('');
      setScheduledAt('');
      await load();
    } catch (e) {
      setError(shownMessage(e, t.common.error));
    } finally {
      setBusy(false);
    }
  };

  const outcomeText: Record<string, string> = { ADVANCE: t.interviewPanel.outcomeAdvance, OFFER: t.interviewPanel.outcomeOffer, REJECT: t.interviewPanel.outcomeReject };
  const canCreate = !!subjectId && Object.values(chosen).some(Boolean);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.interviewPanel.title}</h1>
        <p className="text-gray-500 mt-1">{t.interviewPanel.subtitle}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-blue-600" />
              <CardTitle>{t.interviewPanel.newPanel}</CardTitle>
            </div>
          </CardHeader>
          {error && <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{error}</div>}
          {peopleFailed && <LoadErrorLine onRetry={() => void loadPeople()} testId="interview-people-load-error" />}
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="panel-subject">
                {t.interviewPanel.candidate}
              </label>
              <select
                id="panel-subject"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                data-testid="panel-subject"
                className="block w-full rounded-lg border border-gray-300 dark:border-gray-700 dark:bg-gray-800 px-3 py-2 text-sm"
              >
                <option value="">–</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>{c.fullName}</option>
                ))}
              </select>
            </div>
            <div>
              <span className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                {t.interviewPanel.interviewers}
              </span>
              <div className="max-h-56 overflow-y-auto" data-testid="panel-interviewers">
                {interviewers.map((u) => (
                  <label key={u.id} className="flex min-h-9 cursor-pointer items-center gap-3 rounded-md px-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-800">
                    <input
                      type="checkbox"
                      className="h-6 w-6 shrink-0"
                      checked={!!chosen[u.id]}
                      onChange={(e) => setChosen((p) => ({ ...p, [u.id]: e.target.checked }))}
                    />
                    <span>{u.fullName}</span>
                  </label>
                ))}
              </div>
            </div>
            <Input label={t.interviewPanel.panelTitle} placeholder={t.interviewPanel.titlePlaceholder} value={title} onChange={(e) => setTitle(e.target.value)} />
            <Input label={t.interviewPanel.scheduledAt} type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
            <Button className="w-full" loading={busy} disabled={!canCreate} onClick={create} data-testid="panel-create">
              {t.interviewPanel.create}
            </Button>
          </div>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t.interviewPanel.title}</CardTitle>
          </CardHeader>
          {loadState === 'failed' && <LoadErrorLine onRetry={() => void load()} testId="interview-panels-load-error" />}
          {/* Chips only while something waits: a list nobody owes anything needs no filter. */}
          {(status !== '' || counts.TO_SCORE > 0 || !!counts.TO_DECIDE) && (
            <div className="mb-4 flex flex-wrap items-center gap-2" data-testid="panel-filters">
              <FilterChips
                testId="panel-status"
                value={status}
                onChange={(next) => set({ status: next })}
                options={[
                  { value: '' as const, label: t.interviewPanel.statusAll },
                  { value: 'TO_SCORE' as const, label: t.interviewPanel.statusToScore, count: counts.TO_SCORE },
                  ...(counts.TO_DECIDE === undefined ? [] : [{ value: 'TO_DECIDE' as const, label: t.interviewPanel.statusToDecide, count: counts.TO_DECIDE }]),
                ]}
              />
            </div>
          )}
          {panels.length === 0 && status !== '' ? (
            loadState === 'ready' && <NoMatches onClear={() => set({ status: '' })} />
          ) : panels.length === 0 ? (
            loadState === 'ready' && <p className="text-sm text-gray-400 text-center py-8">{t.interviewPanel.none}</p>
          ) : (
            <div className="space-y-3" data-testid="panel-list">
              {panels.map((p) => (
                <div key={p.id} data-testid={`panel-${p.id}`} className="py-2 border-b border-gray-50 dark:border-gray-800 last:border-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <Link href={`/interviews/${p.id}`} className="text-sm font-medium text-blue-600 hover:underline truncate block">
                        {p.title || t.interviewPanel.title} ·{' '}
                        {p.blind ? `${t.interviewPanel.blindLabelPrefix} #${p.blindLabel}` : p.subjectName}
                      </Link>
                      <p className="text-xs text-gray-400">
                        <RelativeTime date={p.createdAt} /> ·{' '}
                        {t.interviewPanel.progress
                          .replace('{done}', String(p.submittedCount))
                          .replace('{total}', String(p.memberCount))}
                      </p>
                    </div>
                    <Badge variant={p.toDecide ? 'warning' : p.complete ? 'success' : 'default'}>
                      {p.toDecide ? t.interviewPanel.statusToDecide : p.outcome ? outcomeText[p.outcome] ?? p.outcome : p.closedAt ? t.interviewPanel.closed : p.complete ? t.interviewPanel.complete : p.mine && !p.iSubmitted ? t.interviewPanel.statusToScore : t.interviewPanel.waiting}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
          <ListCapNote hasMore={hasMore} limit={limit} step={PANEL_STEP} onLimit={setLimit} />
        </Card>
      </div>
    </div>
  );
}
