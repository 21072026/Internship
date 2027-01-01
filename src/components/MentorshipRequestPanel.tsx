'use client';

import { daysUntilExpiry, isLivePending } from '@/lib/requestExpiryRule';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Send, Clock, CheckCircle2, XCircle, ListChecks, Repeat2, ShieldCheck } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { END_REASON_CODES } from '@/lib/relationLifecycle';
import { useT } from '@/i18n/client';
import { DynamicFields, useDynamicFields } from '@/components/forms/DynamicFields';
import { apiFailure } from '@/lib/apiFailure';
import { askedMentor, forgetAskedMentor, keepAskedMentor } from '@/lib/askedMentor';
import { loadJson } from '@/lib/loadJson';
import { usePanelData } from '@/lib/usePanelData';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';

interface Gate { profile: boolean; cv: boolean; complete: boolean; missing: ('profile' | 'cv')[] }

interface RequestRow {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'EXPIRED';
  message?: string | null;
  /** Expiry and an admin's cancellation reason (#1775). */
  expiresAt?: string | null;
  cancelReason?: string | null;
  preferredMentor?: { id: string; fullName: string } | null;
  /** Set when this request asks to replace a live pairing (#1801). */
  replacesRelationId?: string | null;
  createdAt: string;
  decidedAt?: string | null;
}

// Directory mentors for the optional "preferred mentor" picker (#939) — the
// consent-gated GET /api/mentors contract (story #900).
interface DirectoryMentor {
  id: string;
  fullName: string;
  displayName?: string | null;
}

// Mentee-side "request a mentor" panel (#590), shown on the portal dashboard
// while the mentee has no active mentorship. One PENDING request at a time;
// the latest decision stays visible.
//
// RE-MATCH MODE (#1801): pass `rematchRelationId` and the same panel becomes
// "ask for a different mentor" for a mentee who DOES have a live pairing —
// collapsed behind a quiet link, reason category required, note optional. One
// component rather than a second parallel form; the differences are the
// endpoint, the required reason and the promise printed on it that the current
// mentor is never shown what was written.
export function MentorshipRequestPanel({ rematchRelationId }: { rematchRelationId?: string } = {}) {
  const t = useT();
  const q = t.mentorshipRequests;
  const rm = t.rematchRequest;
  const dir = t.mentorDirectory;
  // The org's request questions (#1803). Answers are the person's own, saved
  // before the request so the matcher reads them when it ranks this request.
  const customFields = useDynamicFields('MENTORSHIP_REQUEST');
  const isRematch = !!rematchRelationId;
  const [rematchOpen, setRematchOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  // "Request this mentor" deep link (#1773): the directory card and the public
  // profile both link here as /portal?mentor=<id>. It only ever PRESELECTS the
  // picker below — POST /api/mentorship-requests re-validates the id against
  // active MENTOR + publicProfile + a live MENTOR_DIRECTORY_VISIBILITY consent,
  // and that server rule is the only thing that decides.
  const searchParams = useSearchParams();
  const requestedMentorId = searchParams.get('mentor') ?? '';
  // Without the parameter: the mentor picked before the profile was complete.
  const userId = useSession().data?.user?.id ?? '';
  const [keptMentorId, setKeptMentorId] = useState('');
  useEffect(() => {
    if (!userId || isRematch) return;
    if (requestedMentorId) keepAskedMentor(userId, requestedMentorId);
    else setKeptMentorId(askedMentor(userId));
  }, [userId, requestedMentorId, isRematch]);
  const wantedMentorId = requestedMentorId || keptMentorId;
  const panelRef = useRef<HTMLDivElement>(null);
  const [requests, setRequests] = useState<RequestRow[] | null>(null);
  const [gate, setGate] = useState<Gate | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [message, setMessage] = useState('');
  // Matching preferences (#939): free-text field, comma-separated languages,
  // and an optional preferred mentor from the consent-gated directory.
  const [preferredField, setPreferredField] = useState('');
  const [preferredLanguages, setPreferredLanguages] = useState('');
  const [preferredMentorId, setPreferredMentorId] = useState('');
  // The ?mentor=<id> deep link is resolved by its OWN lookup, kept separate
  // from the picker's page of options — see the effects below.
  const [requestedMentor, setRequestedMentor] = useState<DirectoryMentor | null>(null);
  const [requestedMentorChecked, setRequestedMentorChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = async () => {
    const got = await loadJson<{ requests?: RequestRow[]; gate?: Gate | null }>('/api/mentorship-requests');
    setLoadFailed(got.state === 'failed');
    // Shown as a failure: a request that is waiting must not look unsent.
    if (got.state === 'failed') return;
    setRequests(got.state === 'ok' ? got.data.requests ?? [] : []);
    setGate(got.state === 'ok' ? got.data.gate ?? null : null);
  };

  useEffect(() => { void load(); }, []);

  // Only directory-visible mentors are offered — the same set the server
  // accepts as preferredMentorId. This is one page of OPTIONS, nothing more: it
  // is capped at the API's maximum of 50 while the directory itself pages
  // through all of them, so "not in here" says nothing about whether a given
  // mentor exists, and a longer directory is linked below the picker.
  const mentorPage = usePanelData<{ mentors?: DirectoryMentor[]; total?: number }>('/api/mentors?pageSize=50');
  const mentors = useMemo(() => mentorPage.data?.mentors ?? [], [mentorPage.data]);
  const moreMentors = (mentorPage.data?.total ?? 0) > mentors.length;

  // Resolve ?mentor=<id> with a lookup of its own (`mentorId=` re-runs the same
  // consent-gated where-clause for that one id). Deriving this from the paged
  // list instead would misreport the 51st directory mentor as gone, and would
  // turn any failed fetch into a positive claim that the mentor is gone: the
  // `checked` flag is set ONLY on a successful response, so a 401/500/offline
  // falls back to silence rather than to a wrong answer.
  useEffect(() => {
    if (!wantedMentorId) return;
    let cancelled = false;
    fetch(`/api/mentors?mentorId=${encodeURIComponent(wantedMentorId)}&pageSize=1`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('mentor lookup failed'))))
      .then((d: { mentors?: DirectoryMentor[] }) => {
        if (cancelled) return;
        setRequestedMentor(d.mentors?.[0] ?? null);
        setRequestedMentorChecked(true);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [wantedMentorId]);

  // Seed the picker once the id has resolved to a real, directory-visible
  // mentor. The picker stays editable — a later manual choice is never
  // overwritten, because this only fills a still-empty value.
  useEffect(() => {
    if (!requestedMentor) return;
    setPreferredMentorId((current) => current || requestedMentor.id);
  }, [requestedMentor]);

  // The form sits far below the first steps on a phone: whoever came to ask for
  // a mentor is taken to it, once, unless they have already scrolled.
  const loaded = requests !== null;
  const shown = useRef(false);
  useEffect(() => {
    if (!loaded || !requestedMentorId || isRematch || shown.current) return;
    shown.current = true;
    if (window.scrollY < 50) panelRef.current?.scrollIntoView({ block: 'start' });
  }, [loaded, requestedMentorId, isRematch]);

  if (!requests || loadFailed) return loadFailed ? <LoadErrorLine onRetry={() => void load()} testId="mentorship-request-load-error" /> : null;
  // The resolved mentor may sit past the picker's first page, so it is merged
  // into the options — otherwise the deep link would preselect a value the
  // <Select> cannot render, and the "pick another one" advice below would point
  // at a list that does not contain the mentor in question.
  const mentorOptions =
    requestedMentor && !mentors.some((m) => m.id === requestedMentor.id)
      ? [...mentors, requestedMentor]
      : mentors;
  // Only claim a mentor is gone when the lookup actually said so, and only
  // while nothing is selected — once the mentee picks someone the notice would
  // contradict the confirmation line right above it.
  const requestedMentorMissing =
    Boolean(requestedMentorId) && requestedMentorChecked && !requestedMentor && !preferredMentorId;
  const selectedMentor = mentorOptions.find((m) => m.id === preferredMentorId);
  // In re-match mode "pending" means a re-match open on THIS pairing, not any
  // pending request the mentee happens to have.
  // A PENDING request past its expiry no longer blocks (#1775) — the server
  // already lets a new one through before the daily sweep marks it EXPIRED.
  const now = new Date();
  const live = (r: RequestRow) =>
    isLivePending({ status: r.status, createdAt: new Date(r.createdAt), expiresAt: r.expiresAt ? new Date(r.expiresAt) : null }, now);
  const pending = isRematch
    ? requests.find((r) => live(r) && r.replacesRelationId === rematchRelationId)
    : requests.find((r) => live(r));
  const daysLeft = pending
    ? daysUntilExpiry({ createdAt: new Date(pending.createdAt), expiresAt: pending.expiresAt ? new Date(pending.expiresAt) : null }, now)
    : null;
  const latest = requests[0];

  const submitRematch = async () => {
    setBusy(true);
    setErr('');
    try {
      const res = await fetch(`/api/mentorship/${encodeURIComponent(rematchRelationId!)}/rematch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason,
          note: note.trim() || undefined,
          preferredMentorId: preferredMentorId || undefined,
        }),
      });
      if (res.ok) {
        setReason('');
        setNote('');
        setPreferredMentorId('');
        setRematchOpen(false);
        await load();
      } else {
        const d = await res.json().catch(() => ({}));
        if (d.code === 'rate_limited') setErr(q.rateLimited);
        else if (d.code === 'already_pending_rematch') setErr(rm.alreadyPending);
        else if (d.code === 'reason_required' || d.code === 'invalid_reason') setErr(rm.reasonRequired);
        else if (d.error === 'invalid_preferred_mentor') setErr(rm.invalidMentor);
        else setErr(apiFailure(res, d, t));
      }
    } catch {
      setErr(t.common.error);
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!customFields.validate()) return;
    setBusy(true);
    setErr('');
    const languages = preferredLanguages
      .split(',')
      .map((l) => l.trim())
      .filter(Boolean);
    try {
      if (await customFields.save()) {
        setErr(t.dynamicFields.answersFailed);
        return;
      }
      const res = await fetch('/api/mentorship-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: message.trim() || undefined,
          preferredField: preferredField.trim() || undefined,
          preferredLanguages: languages.length ? languages : undefined,
          preferredMentorId: preferredMentorId || undefined,
        }),
      });
      if (res.ok) {
        setMessage('');
        setPreferredField('');
        setPreferredLanguages('');
        setPreferredMentorId('');
        setKeptMentorId('');
        forgetAskedMentor();
        await load();
      } else {
        const d = await res.json().catch(() => ({}));
        if (d.code === 'rate_limited') setErr(q.rateLimited);
        else if (d.code === 'already_pending') setErr(q.alreadyPending);
        else if (d.code === 'mentor_self_match_full') setErr(dir.selfMatchFullError);
        else setErr(apiFailure(res, d, t));
      }
    } catch {
      setErr(t.common.error);
    } finally {
      setBusy(false);
    }
  };

  // ── Re-match mode ──────────────────────────────────────────────────────────
  // Its own testid, deliberately: `mentorship-request` still means "this mentee
  // has no mentor yet", and an existing spec asserts that panel is absent once
  // a pairing exists.
  if (isRematch) {
    return (
      <Card className="mb-6" data-testid="rematch-request">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Repeat2 className="h-5 w-5 text-blue-600" />
            <CardTitle>{rm.title}</CardTitle>
          </div>
        </CardHeader>
        {pending ? (
          <p
            className="text-sm text-amber-700 dark:text-amber-400 flex items-center gap-2"
            data-testid="rematch-pending"
          >
            <Clock className="h-4 w-4" /> {rm.pendingInfo}
          </p>
        ) : !rematchOpen ? (
          <>
            <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">{rm.intro}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => setRematchOpen(true)} data-testid="rematch-open">
              {rm.openCta}
            </Button>
          </>
        ) : (
          <>
            <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">{rm.formIntro}</p>
            <p
              className="mb-3 flex items-start gap-2 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-700"
              data-testid="rematch-privacy"
            >
              <ShieldCheck className="h-4 w-4 flex-shrink-0 mt-0.5" /> {rm.privacy}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
              <Select
                label={rm.reasonLabel}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                options={[
                  { value: '', label: rm.reasonNone },
                  ...END_REASON_CODES.map((code) => ({ value: code, label: rm.reasons[code] })),
                ]}
                data-testid="rematch-reason"
              />
              <Select
                label={rm.preferredMentorLabel}
                value={preferredMentorId}
                onChange={(e) => setPreferredMentorId(e.target.value)}
                options={[
                  { value: '', label: q.preferredMentorNone },
                  ...mentorOptions.map((m) => ({ value: m.id, label: m.displayName || m.fullName })),
                ]}
                data-testid="rematch-preferred-mentor"
              />
            </div>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              aria-label={rm.notePlaceholder}
              placeholder={rm.notePlaceholder}
              rows={3}
              maxLength={2000}
              showCounter
              wrapperClassName="mb-2"
              data-testid="rematch-note"
            />
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">{rm.staysLive}</p>
            {err && <p role="alert" className="text-xs text-red-600 mb-2" data-testid="rematch-error">{err}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" loading={busy} disabled={!reason} onClick={submitRematch} data-testid="rematch-submit">
                <Send className="h-4 w-4 mr-1" /> {rm.submit}
              </Button>
              <Button type="button" variant="outline" onClick={() => { setRematchOpen(false); setErr(''); }} data-testid="rematch-cancel">
                {t.common.cancel}
              </Button>
            </div>
          </>
        )}
      </Card>
    );
  }

  return (
    <Card ref={panelRef} className="mb-6 scroll-mt-20" data-testid="mentorship-request">
      <CardHeader><CardTitle>{q.title}</CardTitle></CardHeader>
      {pending ? (
        <>
          <p className="text-sm text-amber-700 dark:text-amber-400 flex items-center gap-2" data-testid="request-pending">
            <Clock className="h-4 w-4" /> {q.pendingInfo}
          </p>
          {daysLeft != null && (
            <p className="mt-1 text-xs text-gray-600 dark:text-gray-400" data-testid="request-expires-in">
              {daysLeft > 0 ? q.expiresIn.replace('{n}', String(daysLeft)) : q.expiresToday}
            </p>
          )}
          {/* A "request this mentor" click that lands here has nowhere to go —
              the form is hidden while a request is pending. Say so, rather than
              dropping the ?mentor= param without a trace (#1773). Not when the
              pending request already names that mentor, though: that is the
              state a successful submit from this very panel leaves behind, and
              "not added" would be exactly backwards. */}
          {requestedMentorId && pending.preferredMentor?.id !== requestedMentorId && (
            <p
              className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700"
              data-testid="request-preferred-mentor-pending"
            >
              {dir.requestedMentorPending}
            </p>
          )}
        </>
      ) : (
        <>
          {latest?.status === 'APPROVED' && (
            <p className="text-sm text-green-700 dark:text-green-400 flex items-center gap-2 mb-3">
              <CheckCircle2 className="h-4 w-4" /> {q.approvedInfo}
            </p>
          )}
          {latest?.status === 'REJECTED' && (
            <p className="text-sm text-gray-600 dark:text-gray-300 flex items-center gap-2 mb-3">
              <XCircle className="h-4 w-4" /> {q.rejectedInfo}
            </p>
          )}
          {(latest?.status === 'EXPIRED' || (latest && latest.status === 'PENDING' && !live(latest))) && (
            <p className="text-sm text-gray-600 dark:text-gray-300 flex items-center gap-2 mb-3" data-testid="request-expired">
              <Clock className="h-4 w-4" /> {q.expiredInfo}
            </p>
          )}
          {latest?.status === 'CANCELLED' && (
            <p className="text-sm text-gray-600 dark:text-gray-300 flex items-center gap-2 mb-3" data-testid="request-cancelled">
              <XCircle className="h-4 w-4" /> {q.cancelledInfo.replace('{reason}', latest.cancelReason ?? '')}
            </p>
          )}
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">{q.hint}</p>
          {selectedMentor && (
            <p
              className="mb-3 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-700"
              data-testid="request-preferred-mentor-confirmation"
            >
              {dir.requestingMentor.replace('{name}', selectedMentor.displayName || selectedMentor.fullName)}
            </p>
          )}
          {requestedMentorMissing && (
            <p
              className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700"
              data-testid="request-preferred-mentor-unavailable"
            >
              {dir.requestedMentorUnavailable}
            </p>
          )}
          <Textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            aria-label={q.messagePlaceholder}
            placeholder={q.messagePlaceholder}
            rows={3}
            maxLength={TEXT_LIMITS.mentorshipRequestMessage}
            showCounter
            wrapperClassName="mb-2"
          />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-1.5">
            <Input
              label={q.preferredFieldLabel}
              value={preferredField}
              onChange={(e) => setPreferredField(e.target.value)}
              placeholder={q.preferredFieldPlaceholder}
              maxLength={120}
              data-testid="request-preferred-field"
            />
            <Input
              label={q.preferredLanguagesLabel}
              value={preferredLanguages}
              onChange={(e) => setPreferredLanguages(e.target.value)}
              placeholder={q.preferredLanguagesPlaceholder}
              data-testid="request-preferred-languages"
            />
            <Select
              label={q.preferredMentorLabel}
              value={preferredMentorId}
              onChange={(e) => { setPreferredMentorId(e.target.value); forgetAskedMentor(); }}
              options={[
                { value: '', label: q.preferredMentorNone },
                ...mentorOptions.map((m) => ({ value: m.id, label: m.displayName || m.fullName })),
              ]}
              data-testid="request-preferred-mentor"
            />
          </div>
          {mentorPage.failed && <LoadErrorLine onRetry={mentorPage.reload} testId="request-mentors-load-error" />}
          {moreMentors && (
            <Link href="/mentors" className="mb-2 inline-block py-1.5 text-xs text-blue-600 hover:underline" data-testid="request-all-mentors">{q.allMentors}</Link>
          )}
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">{q.preferencesHint}</p>
          <div className="mb-3">
            <DynamicFields state={customFields} />
          </div>
          {err && <p role="alert" className="text-xs text-red-600 mb-2">{err}</p>}
          {gate && !gate.complete && (
            <div className="mb-2 rounded-lg bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800 p-3" data-testid="request-gate">
              <p className="text-xs font-medium text-amber-800 dark:text-amber-300 flex items-center gap-1.5 mb-1">
                <ListChecks className="h-4 w-4" /> {q.gateTitle}
              </p>
              {/* `inline-block py-1.5` on the links, `space-y-1` between the
                  items: a bare `text-xs` link is a 16px-tall tap target, under
                  WCAG 2.2 AA 2.5.8's 24px floor (#826). 12px text + 6px padding
                  each side lands at 28px rather than exactly 24, so rounding
                  cannot put it back under. The spacing keeps the two adjacent
                  targets from colliding, which is the other half of that SC. */}
              <ul className="text-xs text-amber-700 dark:text-amber-400 list-disc pl-4 space-y-1">
                {gate.missing.includes('profile') && (
                  <li><Link href="/portal/profile" className="underline inline-block py-1.5">{q.gateProfile}</Link></li>
                )}
                {gate.missing.includes('cv') && (
                  <li><Link href="/portal/profile" className="underline inline-block py-1.5">{q.gateCv}</Link></li>
                )}
              </ul>
            </div>
          )}
          <Button type="button" loading={busy} disabled={!!gate && !gate.complete} onClick={submit} data-testid="request-submit">
            <Send className="h-4 w-4 mr-1" /> {q.submit}
          </Button>
        </>
      )}
    </Card>
  );
}
