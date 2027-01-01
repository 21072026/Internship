'use client';

// The panels you are on, plus (for an admin or a mentor running a round) the
// form that convenes a new one (#824).

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { ColleagueChecklist } from '@/components/ColleagueChecklist';
import { NewItemCard, useNewItem } from '@/components/admin/NewItemCard';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { useToast } from '@/components/ui/Toast';
import { May } from '@/lib/adminTierClient';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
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
  calledOff: boolean;
  scoresMissing: boolean;
  createdAt: string;
  memberCount: number;
  submittedCount: number;
  complete: boolean;
  mine: boolean;
  iSubmitted: boolean;
}

type PanelCounts = { TO_SCORE: number; TO_DECIDE?: number; SCORES_MISSING?: number };

const PANEL_STEP = 100;
const STATUSES = ['', 'TO_SCORE', 'SCORES_MISSING', 'TO_DECIDE'] as const;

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
  const [candidatesFailed, setCandidatesFailed] = useState(false);
  const [subjectId, setSubjectId] = useState('');
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const toast = useToast();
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

  const loadCandidates = useCallback(async () => {
    const got = await loadJson<{ users?: { id: string; fullName: string; role: string }[] }>('/api/users?view=picker&roles=MENTEE');
    setCandidatesFailed(got.state === 'failed');
    if (got.state === 'ok') setCandidates((got.data.users ?? []).filter((u) => u.role === 'MENTEE'));
  }, []);
  // Nothing at all yet: the form is the page.
  const newPanel = useNewItem(loadState === 'ready' && status === '' && panels.length === 0);
  const formOpen = newPanel.open;
  useEffect(() => { if (formOpen) void loadCandidates(); }, [formOpen, loadCandidates]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/interview-panels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subjectId,
          interviewerIds: [...chosen],
          title: title.trim() || undefined,
          scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : undefined,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new ShownError(apiFailure(res, body, t));
      setSubjectId('');
      setChosen(new Set());
      setTitle('');
      setScheduledAt('');
      toast(t.interviewPanel.created);
      newPanel.setOpen(false);
      await load();
    } catch (e) {
      setError(shownMessage(e, t.common.error));
    } finally {
      setBusy(false);
    }
  };

  const outcomeText: Record<string, string> = { ADVANCE: t.interviewPanel.outcomeAdvance, OFFER: t.interviewPanel.outcomeOffer, REJECT: t.interviewPanel.outcomeReject };

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.interviewPanel.title}</h1>
        <p className="text-gray-500 mt-1">{t.interviewPanel.subtitle}</p>
      </div>

      {/* The list is what people come back for; the form waits behind its button (docs/lists.md). */}
      <May permission="company.write" wholeOrg>
        <NewItemCard item={newPanel} name="panel" title={t.interviewPanel.newPanel} className="mb-6">
          {error && <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{error}</div>}
          {candidatesFailed && <LoadErrorLine onRetry={() => void loadCandidates()} testId="interview-people-load-error" />}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-4">
              <SearchSelect
                label={t.interviewPanel.candidate}
                value={subjectId}
                onChange={setSubjectId}
                options={candidates.map((c) => ({ value: c.id, label: c.fullName }))}
                placeholder="–"
                testId="panel-subject"
              />
              <Input label={t.interviewPanel.panelTitle} placeholder={t.interviewPanel.titlePlaceholder} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />
              <Input label={t.interviewPanel.scheduledAt} type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
            </div>
            <ColleagueChecklist legend={t.interviewPanel.interviewers} chosen={chosen} onChange={setChosen} testId="panel-interviewers" />
          </div>
          <Button className="mt-4" loading={busy} disabled={!subjectId || chosen.size === 0} onClick={create} data-testid="panel-create">
            {t.interviewPanel.create}
          </Button>
        </NewItemCard>
      </May>

      <Card>
        {loadState === 'failed' && <LoadErrorLine onRetry={() => void load()} testId="interview-panels-load-error" />}
        {/* Chips only while something waits: a list nobody owes anything needs no filter. */}
        {(status !== '' || counts.TO_SCORE > 0 || !!counts.TO_DECIDE || !!counts.SCORES_MISSING) && (
          <div className="mb-4 flex flex-wrap items-center gap-2" data-testid="panel-filters">
            <FilterChips
              testId="panel-status"
              value={status}
              onChange={(next) => set({ status: next })}
              options={[
                { value: '' as const, label: t.interviewPanel.statusAll },
                { value: 'TO_SCORE' as const, label: t.interviewPanel.statusToScore, count: counts.TO_SCORE },
                ...(counts.SCORES_MISSING === undefined ? [] : [{ value: 'SCORES_MISSING' as const, label: t.interviewPanel.statusScoresMissing, count: counts.SCORES_MISSING }]),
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
                  <Badge variant={p.toDecide || p.scoresMissing ? 'warning' : p.complete ? 'success' : 'default'}>
                    {p.toDecide ? t.interviewPanel.statusToDecide : p.outcome ? outcomeText[p.outcome] ?? p.outcome : p.closedAt ? t.interviewPanel.closed : p.complete ? t.interviewPanel.complete : p.calledOff ? t.interviewPanel.calledOff : p.mine && !p.iSubmitted ? t.interviewPanel.statusToScore : p.scoresMissing ? t.interviewPanel.statusScoresMissing : t.interviewPanel.waiting}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        )}
        <ListCapNote hasMore={hasMore} limit={limit} step={PANEL_STEP} onLimit={setLimit} />
      </Card>
    </div>
  );
}
