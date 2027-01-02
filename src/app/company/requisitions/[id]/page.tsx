'use client';

import { RecordTitle } from '@/components/RecordTitle';
import { useOnce } from '@/lib/useOnce';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { PhoneFilters } from '@/components/ui/PhoneFilters';
import { Textarea } from '@/components/ui/Textarea';
import { Badge } from '@/components/ui/Badge';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { fillTemplate } from '@/components/ui/fillTemplate';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { InterviewRequestForm } from '@/components/InterviewRequestForm';
import { useT, useLocale } from '@/i18n/client';
import { formatDateTimeWithZone } from '@/lib/relativeTime';
import { viewerTimeZone } from '@/lib/timezone';
import { UNSPECIFIED_INTERVIEW_DECLINE_REASON } from '@/lib/interviewDeclineReasons';
import {
  APPLICATION_STAGES,
  COMPANY_TARGET_STAGES,
  DISPOSITION_CODES,
  nextStages,
  type ApplicationStage,
} from '@/lib/applications';
import { contentLang } from '@/lib/contentLanguage';
import { PageLoading } from '@/components/ui/Skeleton';
import { apiFailure } from '@/lib/apiFailure';
import { useToast } from '@/components/ui/Toast';
import { sendRequest } from '@/lib/sendRequest';
import { loadJson } from '@/lib/loadJson';
import { MissingRecord } from '@/components/MissingRecord';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';

// The applicant board of one requisition (#1838): a column per application
// stage with the count the server computed (a groupBy, never the length of the
// loaded page), filters that run in SQL, per-column paging, a move control on
// every card (a select, so it is keyboard-reachable — there is no drag), bulk
// moves through /api/applications/bulk-stage, and a drawer with the fields the
// company candidate detail already shows — no e-mail, no phone.

type Card = {
  id: string;
  stage: ApplicationStage;
  createdAt: string;
  mentee: { id: string; fullName: string; city: string | null };
  matchedSkills: string[];
  answered: number;
  // Why this applicant fits (#2042): a sentence, never a score. AI = written
  // on request with the AI pack; RULE = the deterministic one, always there.
  fitReason?: { text: string; source: 'AI' | 'RULE' };
};
type Column = { items: Card[]; page: number; hasMore: boolean };
type Requisition = { id: string; title: string; status: string; openings: number; filled: number };
type Interview = {
  id: string;
  menteeId: string;
  status: string;
  declineReasonCode: string | null;
  declineNote: string | null;
  scheduledAt: string | null;
  cancelReason: string | null;
};
type Filters = { q: string; skill: string; city: string; stage: string };
const EMPTY_FILTERS: Filters = { q: '', skill: '', city: '', stage: '' };

function query(filters: Filters, extra: Record<string, string> = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...filters, ...extra })) if (value) params.set(key, value);
  return params.toString();
}

/** The stages a company may move a card to from where it stands. */
function companyMoves(stage: string): ApplicationStage[] {
  return nextStages(stage).filter((s) => COMPANY_TARGET_STAGES.includes(s));
}

export default function CompanyRequisitionBoardPage() {
  const { id } = useParams<{ id: string }>();
  const t = useT();
  const text = t.requisitionPipeline;
  const irText = t.interviewRequests;
  const locale = useLocale();
  const toast = useToast();
  const [requisition, setRequisition] = useState<Requisition | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [columns, setColumns] = useState<Record<string, Column>>({});
  const [requests, setRequests] = useState<Interview[]>([]);
  const [candidates, setCandidates] = useState<{ id: string; fullName: string }[]>([]);
  const [draft, setDraft] = useState<Filters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkStage, setBulkStage] = useState('');
  const [bulkReason, setBulkReason] = useState('');
  const [notice, setNotice] = useState('');
  const [writingReasons, setWritingReasons] = useState(false);
  const [error, setError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [missing, setMissing] = useState(false);
  const [drawerFor, setDrawerFor] = useState<Card | null>(null);
  const [addId, setAddId] = useState('');
  const [addNote, setAddNote] = useState('');

  // One change at a time (#4195): a second click would race the first and be told
  // somebody else had moved the applicant.
  const [busy, once] = useOnce();
  // The page's error line sits above a long board, so a refusal is a toast too.
  const refuse = (message: string) => { setError(message); toast(message, 'error'); };

  const [loadingMore, onceMore] = useOnce();
  const beginLoad = useLatestRequest();
  const shownFilters = useRef(filters);
  shownFilters.current = filters;

  const load = useCallback(async () => {
    const isLatest = beginLoad();
    const answers = await Promise.all([
      fetch(`/api/company/requisitions/${id}/applications?${query(filters)}`),
      loadJson<{ requests?: Interview[] }>(`/api/interview-requests?requisitionId=${id}`),
      loadJson<{ relations?: { mentee: { id: string; fullName: string } }[] }>('/api/mentorship'),
    ]).catch(() => null);
    if (!isLatest()) return;
    // No connection: the same failure as a refusal, or the page would load forever.
    if (!answers) { setLoadFailed(true); return; }
    const [board, interviews, rels] = answers;
    if (board.status === 403 || board.status === 404) { setMissing(true); return; }
    if (!board.ok) { setLoadFailed(true); return; }
    const body = await board.json();
    setLoadFailed(false);
    setRequisition(body.requisition);
    setCounts(body.counts ?? {});
    setColumns(body.columns ?? {});
    // A side list that did not answer keeps what it had, and says so.
    if (interviews.state === 'failed' || rels.state === 'failed') setError(text.errors.loadFailed);
    if (interviews.state === 'ok') setRequests(interviews.data.requests ?? []);
    if (rels.state === 'ok') setCandidates((rels.data.relations ?? []).map((relation) => relation.mentee));
    setSelected(new Set());
  }, [id, filters, text.errors.loadFailed, beginLoad]);
  useEffect(() => { void load(); }, [load]);

  // One page at a time: a second click before the answer added the same page twice.
  const loadMore = (stage: ApplicationStage) => onceMore(async () => {
    const next = (columns[stage]?.page ?? 1) + 1;
    const got = await loadJson<{ columns?: Partial<Record<ApplicationStage, Column>> }>(`/api/company/requisitions/${id}/applications?${query(filters, { column: stage, page: String(next) })}`);
    if (got.state !== 'ok') { refuse(text.errors.loadFailed); return; }
    const page = got.data.columns?.[stage];
    // The filters changed meanwhile: this page belongs to a board no longer shown.
    if (!page || shownFilters.current !== filters) return;
    setColumns((prev) => ({ ...prev, [stage]: { items: [...(prev[stage]?.items ?? []), ...page.items], page: page.page, hasMore: page.hasMore } }));
  });

  // The AI sentences for the top applicants (#2042). The order and the
  // rule-based sentences never depend on this call; it only replaces wording.
  const writeReasons = async () => {
    setError(''); setNotice(''); setWritingReasons(true);
    try {
      const res = await sendRequest(`/api/company/requisitions/${id}/fit-reasons`, { method: 'POST' });
      const body = res.ok ? await res.json() : null;
      if (!body || body.ai !== 'ok') setNotice(body?.ai === 'not_entitled' ? text.fit.locked : text.fit.unavailable);
      else await load();
    } finally {
      setWritingReasons(false);
    }
  };

  const move = (card: Card, toStage: string, dispositionCode?: string) => once(async () => {
    setError(''); setNotice('');
    const res = await sendRequest(`/api/applications/${card.id}/stage`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toStage, expectedStage: card.stage, ...(dispositionCode ? { dispositionCode } : {}) }),
    });
    if (res.status === 409) refuse(text.errors.conflict);
    else if (!res.ok) { refuse(apiFailure(res, await res.json().catch(() => null), t, { fallback: text.errors.moveFailed })); return; }
    await load();
  });

  const bulkMove = () => once(async () => {
    setError(''); setNotice('');
    const res = await sendRequest('/api/applications/bulk-stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [...selected], toStage: bulkStage, ...(bulkStage === 'REJECTED' ? { dispositionCode: bulkReason } : {}) }),
    });
    if (!res.ok) { refuse(apiFailure(res, await res.json().catch(() => null), t, { fallback: text.errors.moveFailed })); return; }
    const body = (await res.json()) as { moved: string[]; skipped: unknown[] };
    setNotice(text.bulkResult.replace('{moved}', String(body.moved.length)).replace('{skipped}', String(body.skipped.length)));
    setBulkStage(''); setBulkReason('');
    await load();
  });

  const addCandidate = () => once(async () => {
    setError('');
    const res = await sendRequest('/api/company/interests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requisitionId: id, menteeId: addId, status: 'SHORTLISTED', note: addNote }) });
    if (!res.ok) refuse(apiFailure(res, await res.json().catch(() => null), t, { fallback: irText.errors.saveFailed })); else { setAddId(''); setAddNote(''); await load(); }
  });

  const requestInterview = async (menteeId: string, payload: { note?: string; proposedSlots?: string[] }) => {
    const res = await sendRequest('/api/interview-requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requisitionId: id, menteeId, ...payload }) });
    if (!res.ok) refuse(apiFailure(res, await res.json().catch(() => null), t, { fallback: irText.errors.saveFailed })); else await load();
  };

  const toggle = (cardId: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(cardId)) next.delete(cardId); else next.add(cardId);
    return next;
  });

  // The newest request per candidate — the list arrives newest first, so the first one wins.
  const requestFor = useMemo(() => {
    const byMentee = new Map<string, Interview>();
    for (const r of requests) if (!byMentee.has(r.menteeId)) byMentee.set(r.menteeId, r);
    return byMentee;
  }, [requests]);
  const reasonOptions = DISPOSITION_CODES.map((code) => ({ value: code, label: t.dispositionCodes[code] }));

  if (missing && !requisition) return <MissingRecord backHref="/company/requisitions" />;
  if (loadFailed && !requisition) return <LoadErrorCard onRetry={() => void load()} testId="requisition-load-error" />;
  if (!requisition) return <PageLoading label={t.common.loading} />;
  const fillPct = requisition.openings > 0 ? Math.min(100, Math.round((requisition.filled / requisition.openings) * 100)) : 0;
  const submitFilters = (e: FormEvent) => { e.preventDefault(); setFilters(draft); };

  return (
    <div data-testid="requisition-board">
      <Link href="/company/requisitions" className="text-sm text-blue-600 dark:text-blue-400">← {t.requisitions.title}</Link>
      <header className="my-5 space-y-3" data-testid="requisition-header">
        <div className="flex flex-wrap items-center gap-3">
          <RecordTitle name={requisition.title} />
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{requisition.title}</h1>
          <Badge data-testid="requisition-status">{(t.requisitions.statuses as Record<string, string>)[requisition.status] ?? requisition.status}</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm text-gray-700 dark:text-gray-300">
          <span>{text.openings}: <strong data-testid="requisition-openings">{requisition.openings}</strong></span>
          <span>{text.filled}: <strong data-testid="requisition-filled">{requisition.filled}</strong></span>
          <div
            className="h-2 w-40 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={requisition.openings}
            aria-valuenow={requisition.filled}
            aria-label={text.fillProgress.replace('{filled}', String(requisition.filled)).replace('{openings}', String(requisition.openings))}
          >
            <div className="h-full bg-green-600" style={{ width: `${fillPct}%` }} />
          </div>
        </div>
      </header>

      <div className="mb-3 flex flex-wrap items-center gap-3" data-testid="board-fit">
        <Button size="sm" variant="outline" loading={writingReasons} onClick={() => void writeReasons()} data-testid="board-fit-write">
          {writingReasons ? text.fit.writing : text.fit.write}
        </Button>
        <p className="text-xs text-gray-600 dark:text-gray-400">{text.fit.disclosure}</p>
      </div>
      {error && <p className="mb-3 text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}
      {notice && <p className="mb-3 text-sm text-green-700 dark:text-green-400" role="status" data-testid="board-notice">{notice}</p>}

      <form onSubmit={submitFilters} className="mb-4 flex flex-wrap items-center gap-2 sm:grid sm:grid-cols-2 sm:gap-3 lg:grid-cols-5" data-testid="board-filters">
        <div className="min-w-0 basis-full sm:basis-auto">
          <Input aria-label={text.filters.search} placeholder={text.filters.search} value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} data-testid="board-filter-q" />
        </div>
        <PhoneFilters label={text.filters.toggle} active={[filters.skill, filters.city, filters.stage].filter(Boolean).length}>
          <Input aria-label={text.filters.skill} placeholder={text.filters.skill} value={draft.skill} onChange={(e) => setDraft({ ...draft, skill: e.target.value })} data-testid="board-filter-skill" />
          <Input aria-label={text.filters.city} placeholder={text.filters.city} value={draft.city} onChange={(e) => setDraft({ ...draft, city: e.target.value })} data-testid="board-filter-city" />
          <Select
            aria-label={text.filters.stage}
            value={draft.stage}
            onChange={(e) => setDraft({ ...draft, stage: e.target.value })}
            options={[{ value: '', label: text.filters.allStages }, ...APPLICATION_STAGES.map((s) => ({ value: s, label: text.stages[s] }))]}
            data-testid="board-filter-stage"
          />
        </PhoneFilters>
        <div className="flex gap-2">
          <Button type="submit" data-testid="board-filter-apply">{text.filters.apply}</Button>
          {Object.values(filters).some(Boolean) && <Button type="button" variant="outline" onClick={() => { setDraft(EMPTY_FILTERS); setFilters(EMPTY_FILTERS); }}>{text.filters.reset}</Button>}
        </div>
      </form>

      {selected.size > 0 && (
        <div className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-900 dark:bg-blue-950/30" data-testid="bulk-bar">
          <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{text.selectedCount.replace('{count}', String(selected.size))}</span>
          <div className="w-48">
            <Select aria-label={text.moveTo} value={bulkStage} onChange={(e) => setBulkStage(e.target.value)} placeholder={text.moveTo}
              options={COMPANY_TARGET_STAGES.map((s) => ({ value: s, label: text.stages[s] }))} data-testid="bulk-stage" />
          </div>
          {bulkStage === 'REJECTED' && (
            <div className="w-56">
              <Select aria-label={text.reason} value={bulkReason} onChange={(e) => setBulkReason(e.target.value)} placeholder={text.reasonPlaceholder} options={reasonOptions} data-testid="bulk-reason" />
            </div>
          )}
          <Button loading={busy} disabled={busy || !bulkStage || (bulkStage === 'REJECTED' && !bulkReason)} onClick={() => void bulkMove()} data-testid="bulk-move">{text.bulkMove}</Button>
          <Button variant="outline" onClick={() => setSelected(new Set())}>{text.clearSelection}</Button>
        </div>
      )}

      <div className="overflow-x-auto pb-3" tabIndex={0} role="region" aria-label={requisition.title} data-testid="applicant-board">
        <div className="flex gap-4">
          {APPLICATION_STAGES.map((stage) => {
            const column = columns[stage];
            const headingId = `col-${stage}`;
            return (
              <section key={stage} aria-labelledby={headingId} className="w-72 flex-shrink-0 rounded-xl bg-gray-50 p-3 dark:bg-gray-900/60" data-testid={`applicant-column-${stage}`}>
                <h2 id={headingId} className="mb-3 flex items-center justify-between text-sm font-semibold text-gray-900 dark:text-gray-100">
                  <span>{text.stages[stage]}</span>
                  <span
                    className="rounded-full bg-white px-2 py-0.5 text-xs text-gray-700 dark:bg-gray-800 dark:text-gray-200"
                    title={text.columnCount.replace('{count}', String(counts[stage] ?? 0)).replace('{stage}', text.stages[stage])}
                    data-testid={`applicant-count-${stage}`}
                  >
                    {counts[stage] ?? 0}
                  </span>
                </h2>
                {!column || column.items.length === 0 ? (
                  <p className="text-xs text-gray-600 dark:text-gray-400">{text.columnEmpty}</p>
                ) : (
                  <ul className="space-y-3">
                    {column.items.map((card) => (
                      <ApplicantCard
                        key={card.id}
                        card={card}
                        selected={selected.has(card.id)}
                        onToggle={() => toggle(card.id)}
                        busy={busy}
                        onOpen={() => setDrawerFor(card)}
                        onMove={(to, code) => void move(card, to, code)}
                        request={requestFor.get(card.mentee.id)}
                        onRequestInterview={(payload) => requestInterview(card.mentee.id, payload)}
                        reasonOptions={reasonOptions}
                        locale={locale}
                      />
                    ))}
                  </ul>
                )}
                {column?.hasMore && (
                  <Button size="sm" variant="outline" className="mt-3 w-full" disabled={loadingMore} onClick={() => void loadMore(stage)} data-testid={`applicant-more-${stage}`}>{text.loadMore}</Button>
                )}
              </section>
            );
          })}
        </div>
      </div>

      <details className="mt-6 rounded-lg border border-gray-200 p-3 dark:border-gray-800" data-testid="add-candidate">
        <summary className="cursor-pointer text-sm font-medium text-gray-900 dark:text-gray-100">{text.addCandidate}</summary>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          <Select aria-label={irText.selectCandidate} value={addId} onChange={(e) => setAddId(e.target.value)} placeholder={irText.selectCandidate}
            options={candidates.map((c) => ({ value: c.id, label: c.fullName }))} data-testid="add-candidate-select" />
          <Textarea aria-label={irText.note} value={addNote} onChange={(e) => setAddNote(e.target.value)} placeholder={irText.note} />
        </div>
        <Button className="mt-3" loading={busy} disabled={busy || !addId} onClick={() => void addCandidate()} data-testid="add-candidate-submit">{irText.shortlistAction}</Button>
      </details>

      {drawerFor && <CandidateDrawer card={drawerFor} onClose={() => setDrawerFor(null)} />}
    </div>
  );
}

function ApplicantCard({ card, busy, selected, onToggle, onOpen, onMove, request, onRequestInterview, reasonOptions, locale }: {
  card: Card;
  busy: boolean;
  selected: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onMove: (toStage: string, dispositionCode?: string) => void;
  request: Interview | undefined;
  onRequestInterview: (payload: { note?: string; proposedSlots?: string[] }) => Promise<void>;
  reasonOptions: { value: string; label: string }[];
  locale: string;
}) {
  const t = useT();
  const text = t.requisitionPipeline;
  const irText = t.interviewRequests;
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const moves = companyMoves(card.stage);
  return (
    <li className="rounded-lg border border-gray-200 bg-white p-3 shadow-sm dark:border-gray-700 dark:bg-gray-800" data-testid={`applicant-card-${card.id}`}>
      <div className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4"
          checked={selected}
          onChange={onToggle}
          aria-label={text.select.replace('{name}', card.mentee.fullName)}
          data-testid={`applicant-select-${card.id}`}
        />
        <div className="min-w-0 flex-1">
          <button type="button" className="text-left font-medium text-blue-700 hover:underline dark:text-blue-300" onClick={onOpen} data-testid={`applicant-open-${card.id}`}>
            {card.mentee.fullName}
          </button>
          <p className="text-xs text-gray-600 dark:text-gray-400">
            {fillTemplate(text.applied, { when: <RelativeTime date={card.createdAt} locale={locale} /> })}
            {card.mentee.city ? ` · ${card.mentee.city}` : ''}
          </p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {card.matchedSkills.length === 0
          ? <span className="text-xs text-gray-600 dark:text-gray-400">{text.noMatchedSkills}</span>
          : card.matchedSkills.map((skill) => <Badge key={skill} variant="success">{skill}</Badge>)}
      </div>
      {card.answered > 0 && <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">{text.answered.replace('{count}', String(card.answered))}</p>}
      {card.fitReason && (
        <p className="mt-1 text-xs text-gray-700 dark:text-gray-300" data-testid={`fit-reason-${card.id}`} data-source={card.fitReason.source}>
          {card.fitReason.source === 'AI' && <span className="mr-1 font-medium text-purple-700 dark:text-purple-300">{text.fit.aiMarker}</span>}
          {card.fitReason.text}
        </p>
      )}

      {request && (
        <div className="mt-2 space-y-1 text-sm">
          <Badge>{irText.statuses[request.status as keyof typeof irText.statuses]}</Badge>
          {request.status === 'SCHEDULED' && request.scheduledAt && (
            <p className="font-medium text-gray-900 dark:text-gray-100" data-testid="interview-scheduled-at">
              {irText.scheduledAt.replace('{when}', formatDateTimeWithZone(request.scheduledAt, locale, viewerTimeZone(null)))}
            </p>
          )}
          {request.status === 'CANCELLED' && (
            <p className="text-gray-600 dark:text-gray-300" data-testid="interview-cancelled">
              {request.cancelReason ? irText.cancelledWithReason.replace('{reason}', request.cancelReason) : irText.cancelledNoReason}
            </p>
          )}
          {request.status === 'DECLINED' && (
            <div className="rounded-md bg-red-50 p-2 text-red-800 dark:bg-red-950/30 dark:text-red-200" data-testid={`interview-decline-reason-${request.id}`}>
              <p>
                <span className="font-medium">{irText.declineReasonDisplay}:</span>{' '}
                {(t.interviewDeclineReasons as Record<string, string>)[request.declineReasonCode ?? UNSPECIFIED_INTERVIEW_DECLINE_REASON]
                  ?? request.declineReasonCode
                  ?? t.interviewDeclineReasons.UNSPECIFIED}
              </p>
              {request.declineNote && <p className="mt-1 whitespace-pre-wrap">{request.declineNote}</p>}
            </div>
          )}
        </div>
      )}
      {!request && card.stage === 'SHORTLISTED' && (
        <details className="mt-2" data-testid={`applicant-interview-${card.id}`}>
          <summary className="cursor-pointer text-sm text-blue-700 dark:text-blue-300">{irText.requestInterview}</summary>
          <div className="mt-2"><InterviewRequestForm onSubmit={onRequestInterview} /></div>
        </details>
      )}

      {moves.length === 0 ? (
        <p className="mt-2 text-xs text-gray-600 dark:text-gray-400">{text.noMoves}</p>
      ) : (
        <div className="mt-3 space-y-2">
          <Select aria-label={`${text.moveTo}: ${card.mentee.fullName}`} value={to} onChange={(e) => setTo(e.target.value)} placeholder={text.moveTo}
            options={moves.map((s) => ({ value: s, label: text.stages[s] }))} data-testid={`applicant-move-${card.id}`} />
          {to === 'REJECTED' && (
            <Select aria-label={text.reason} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={text.reasonPlaceholder} options={reasonOptions} data-testid={`applicant-reason-${card.id}`} />
          )}
          <Button size="sm" disabled={busy || !to || (to === 'REJECTED' && !reason)} onClick={() => onMove(to, to === 'REJECTED' ? reason : undefined)} data-testid={`applicant-move-submit-${card.id}`}>
            {text.move}
          </Button>
        </div>
      )}
    </li>
  );
}

type CandidateDetail = {
  id: string;
  fullName: string;
  university: string | null;
  department: string | null;
  graduationYear: number | null;
  city: string | null;
  bio: string | null;
  targetPosition: string | null;
  skills: unknown;
};

function CandidateDrawer({ card, onClose }: { card: Card; onClose: () => void }) {
  const t = useT();
  const text = t.requisitionPipeline;
  const ref = useModalFocus<HTMLDivElement>(true, onClose);
  const [detail, setDetail] = useState<CandidateDetail | null>(null);
  const [verified, setVerified] = useState<{ evaluations: unknown[]; projects: unknown[] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(`/api/company/candidates/${card.mentee.id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((body) => { if (live) { setDetail(body.candidate); setVerified(body.verified); } })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [card.mentee.id]);
  const skills = Array.isArray(detail?.skills) ? (detail.skills as unknown[]).filter((s): s is string => typeof s === 'string') : [];
  const education = [detail?.university, detail?.department, detail?.graduationYear].filter(Boolean).join(' · ');
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="candidate-drawer-title"
        className="h-full w-full max-w-md overflow-y-auto bg-white p-5 shadow-xl dark:bg-gray-900"
        onClick={(e) => e.stopPropagation()}
        data-testid="candidate-drawer"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-gray-600 dark:text-gray-400">{text.drawerTitle}</p>
            <h2 id="candidate-drawer-title" className="text-xl font-bold text-gray-900 dark:text-gray-100">{card.mentee.fullName}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label={text.close} className="rounded p-2 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        {failed ? (
          <p className="text-sm text-gray-600 dark:text-gray-400">{text.noDetail}</p>
        ) : !detail ? (
          <PageLoading label={t.common.loading} rows={3} />
        ) : (
          <div className="space-y-3 text-sm">
            {detail.targetPosition && <p className="font-medium text-blue-700 dark:text-blue-300">{detail.targetPosition}</p>}
            <dl className="space-y-3">
              {education && <div><dt className="font-medium text-gray-900 dark:text-gray-100">{text.education}</dt><dd className="text-gray-700 dark:text-gray-300">{education}</dd></div>}
              {detail.city && <div><dt className="font-medium text-gray-900 dark:text-gray-100">{text.city}</dt><dd className="text-gray-700 dark:text-gray-300">{detail.city}</dd></div>}
              {skills.length > 0 && (
                <div>
                  <dt className="font-medium text-gray-900 dark:text-gray-100">{text.skills}</dt>
                  <dd className="mt-1 flex flex-wrap gap-1">{skills.map((s) => <Badge key={s} variant={card.matchedSkills.includes(s) ? 'success' : 'default'}>{s}</Badge>)}</dd>
                </div>
              )}
              {verified && (
                <div data-testid="candidate-drawer-verified">
                  <dt className="font-medium text-gray-900 dark:text-gray-100">{t.company.verifiedTitle}</dt>
                  <dd className="text-gray-700 dark:text-gray-300">
                    {t.company.verifiedEvaluations}: {verified.evaluations.length} · {t.company.verifiedProjects}: {verified.projects.length}
                  </dd>
                </div>
              )}
            </dl>
            {detail.bio && <p lang={contentLang(detail.bio)} className="whitespace-pre-line text-gray-700 dark:text-gray-300">{detail.bio}</p>}
          </div>
        )}
        <Link href={`/company/candidates/${card.mentee.id}`} className="mt-5 inline-block text-sm font-medium text-blue-700 hover:underline dark:text-blue-300">{text.openProfile}</Link>
      </div>
    </div>
  );
}
