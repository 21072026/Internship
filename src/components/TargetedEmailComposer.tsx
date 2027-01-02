'use client';

import { localDayFromToday } from '@/lib/localDay';
import { StillMissing } from '@/components/ui/StillMissing';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { tabKeys } from '@/components/ui/rovingKeys';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { Button } from '@/components/ui/Button';
import { PlannedThatDay } from '@/components/admin/PlannedThatDay';
import { useRangePick } from '@/lib/rangePick';
import { useT, useLocale } from '@/i18n/client';
import { LanguageBadge, languageBreakdown } from '@/components/LanguageBadge';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { Sparkles, UserRound } from 'lucide-react';
import { locales, type Locale } from '@/i18n/config';
import { BULK_DRAFT_MAX_RECIPIENTS } from '@/lib/outreachRules';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { sendRequest } from '@/lib/sendRequest';
import { loadJson } from '@/lib/loadJson';
import { canonicalEmail, resolveEmail } from '@/lib/localizedEmail';
import { fillEmailPlaceholders, resolveMessageTemplateText, templatePreview, type MessageTemplateDto } from '@/lib/messageTemplates';
import { useOptions } from '@/lib/useOptions';
import { interpolate } from '@/lib/interpolate';
import { PICKED_RECIPIENTS, readKept } from '@/lib/keptInTab';
import { OptionsError } from '@/components/ui/OptionsError';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useToast } from '@/components/ui/Toast';
import { apiFailure } from '@/lib/apiFailure';
import { formatDateTime } from '@/lib/relativeTime';
import { PlannedEmails } from '@/components/PlannedEmails';

interface EmailDraft {
  subject: string;
  body: string;
}

// The outcome templates (#830) sit at the end: they are the ones a mentor is
// sent here to write, and the ones nobody should reach for by accident.
const TEMPLATE_KEYS = [
  'welcome', 'checkin', 'interview', 'followup',
  'outcomeNoMatch', 'outcomePlacedElsewhere', 'outcomePoolInvite',
] as const;

const emptyDraft = (): EmailDraft => ({ subject: '', body: '' });
const blankDrafts = () =>
  Object.fromEntries(locales.map((l) => [l, emptyDraft()])) as Record<Locale, EmailDraft>;
const isWritten = (draft: EmailDraft) => !!draft.subject.trim() && !!draft.body.trim();

// The composer's own narrow read (#1438): GET /api/mentorship?view=recipients
// answers a relation id, its mentee's name and language and the company's name — nothing else.
interface Relation {
  id: string;
  mentee: { id: string; fullName: string; preferredLanguage?: string | null };
  company?: { name: string } | null;
}

/** Recipients per request. */
const SEND_GROUP = 25;

type PairFilter = 'ACTIVE' | 'COMPLETED' | 'ALL';

// Targeted email composer shared by the mentor (/mentor/email) and admin
// (/admin/email) screens — admin ⊇ mentor parity (#708). Fetches the caller's
// mentorship relations (admin gets all) and posts to /api/mentor/email, which
// already authorizes ADMIN and respects each recipient's email opt-out.
//
// `templates` is the `emailTemplates` namespace in every locale (emailTemplateTexts(),
// read by the page on the server): a client import of the dictionary would ship all of it.
//
// `byProgram`: an admin narrows the list to one programme; a mentor may not list them.
export function TargetedEmailComposer({ templates, byProgram = false }: { templates: Record<Locale, Record<string, EmailDraft>>; byProgram?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const { data: session } = useSession();
  const confirm = useConfirm();
  // One page of the recipient list at a time, searched on the server (#1438):
  // a programme of a thousand mentees used to download and render all of them.
  const [relations, setRelations] = useState<Relation[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [serverSearch, setServerSearch] = useState('');
  // Running pairs unless asked otherwise: "Select all" also took everybody a
  // mentor used to look after, and a re-matched mentee once per mentor.
  const [pairs, setPairs] = useState<PairFilter>('ACTIVE');
  const [program, setProgram] = useState('');
  const programOptions = useOptions<{ id: string; name: string }>(byProgram ? '/api/cohorts' : null, 'cohorts');
  const listKey = `${pairs}|${program}|${serverSearch}`;
  const [listLoading, setListLoading] = useState(true);
  // The page whose read failed, so the retry asks for that one again (#4208).
  const [failedPage, setFailedPage] = useState<number | null>(null);
  const toast = useToast();
  const [sendAt, setSendAt] = useState('');
  const [plans, setPlans] = useState(0);
  // The pick, keyed by relation id, kept with what the screen shows for it — so
  // a recipient stays picked (and counted, and in the language mix) after the
  // search moves on to other people.
  const [selected, setSelected] = useState<Record<string, Relation>>({});
  // "Select all" means every match of the filters it was ticked under, not the
  // rows that happen to be loaded; the ids are kept so unticking undoes it.
  const [allFor, setAllFor] = useState<{ list: string; ids: string[] } | null>(null);
  // One message, up to three languages (#1165). The ready-made templates already
  // exist in EN/TR/DE, but only the sender's locale was ever used — so a group of
  // mentees who do not all read the same language got whichever one the sender's
  // UI happened to be in.
  const [drafts, setDrafts] = useState<Record<Locale, EmailDraft>>(blankDrafts);
  const [tab, setTab] = useState<Locale>(locale);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  // Arrived from an outcome notification (#830): ?relation=<id>&template=<key>.
  // The composer is the *preview* step — it fills the draft and ticks the one
  // recipient, then stops. Nothing is sent until the mentor presses send, which
  // is the whole point: a rejection is the most sensitive text this product
  // writes, and the wrong message on the wrong case cannot be recalled.
  const params = useSearchParams();
  const prefillRelation = params.get('relation');
  const prefillTemplate = params.get('template');
  // AI drafts (#2048, part 2). One bulk draft is ONE provider call for every
  // ticked recipient, personalised by {name}; the cost is stated before the
  // button, and above the cap the button is off (the server refuses too). An
  // AI draft fills the editor and is marked until edited — sending stays this
  // screen's Send button, pressed by a person.
  const [aiPurpose, setAiPurpose] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiFilled, setAiFilled] = useState<{ locale: Locale; draft: EmailDraft } | null>(null);

  const recipientsUrl = useCallback(
    (extra: Record<string, string>) => {
      const params = new URLSearchParams({ view: 'recipients', ...extra });
      if (serverSearch) params.set('search', serverSearch);
      if (pairs !== 'ALL') params.set('status', pairs);
      if (program) params.set('program', program);
      return `/api/mentorship?${params}`;
    },
    [serverSearch, pairs, program]
  );

  useEffect(() => {
    const id = setTimeout(() => setServerSearch(search.trim()), 250);
    return () => clearTimeout(id);
  }, [search]);

  const beginRequest = useLatestRequest();
  const load = useCallback(
    async (nextPage: number) => {
      const isLatest = beginRequest();
      setListLoading(true);
      setFailedPage(null);
      const got = await loadJson<{ recipients?: Relation[]; total?: number }>(recipientsUrl({ page: String(nextPage) }));
      if (!isLatest()) return;
      setListLoading(false);
      if (got.state !== 'ok') { setFailedPage(nextPage); return; }
      const rows = got.data.recipients ?? [];
      setRelations((prev) => (nextPage === 1 ? rows : [...prev, ...rows.filter((r) => !prev.some((p) => p.id === r.id))]));
      setTotal(typeof got.data.total === 'number' ? got.data.total : rows.length);
      setPage(nextPage);
    },
    [recipientsUrl, beginRequest]
  );

  useEffect(() => {
    load(1);
  }, [load]);

  const narrowed = !!serverSearch || pairs !== 'ACTIVE' || !!program;
  // The search box re-filters the list in place and moves no focus, so a
  // screen reader hears how many recipients it left (WCAG 4.1.3).
  useFilterAnnouncement(narrowed && !listLoading && failedPage === null ? resultCountMessage(t.a11y, total) : null);

  const chosenRelations = Object.values(selected);
  const chosen = chosenRelations.map((r) => r.id);
  const pick = useRangePick(relations.map((r) => r.id), (ids, on) => {
    setSelected((prev) => on
      ? { ...prev, ...Object.fromEntries(relations.filter((r) => ids.includes(r.id)).map((r) => [r.id, r])) }
      : Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.includes(id))));
    if (!on) setAllFor(null);
  });
  const allChecked = total > 0 && allFor?.list === listKey;

  const toggleAll = async (on: boolean) => {
    if (!on) {
      const ids = new Set(allFor?.ids ?? relations.map((r) => r.id));
      setSelected((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.has(id))));
      setAllFor(null);
      return;
    }
    // Ticked at once; the ids follow, and a failed read unticks it again.
    const list = listKey;
    setAllFor({ list, ids: [] });
    try {
      const res = await fetch(recipientsUrl({ all: '1' }));
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      const rows = (data.recipients ?? []) as Relation[];
      setSelected((prev) => ({ ...prev, ...Object.fromEntries(rows.map((r) => [r.id, r])) }));
      setAllFor({ list, ids: rows.map((r) => r.id) });
    } catch {
      setAllFor(null);
      toast(t.common.error, 'error');
    }
  };
  // One body goes to everyone selected, so the sender should see the languages
  // they are about to write across before they start typing (#1164).
  const breakdown = languageBreakdown(chosenRelations.map((r) => r.mentee.preferredLanguage));

  // Only complete languages travel: a subject with no body (or the reverse)
  // would go out as a broken email, so it is left out and those recipients fall
  // back to a language that was finished.
  const written = locales.filter((l) => isWritten(drafts[l]));

  // Picking a template fills EVERY language at once, not just the one on screen
  // — the whole point is that the sender does not hand-translate.
  const applyTemplate = useCallback((key: string) => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const l of locales) {
        const tpl = templates[l][key];
        if (tpl) next[l] = { subject: tpl.subject, body: tpl.body };
      }
      return next;
    });
  }, [templates]);

  // The organization's own e-mail templates (/admin/message-templates). A language
  // one was not written in is emptied, so no half of the last template stays in it.
  const ownTemplates = useOptions<MessageTemplateDto>('/api/message-templates?channel=email', 'templates');
  const applyOwnTemplate = (id: string) => {
    const tpl = ownTemplates.items.find((one) => one.id === id);
    if (!tpl) return;
    const body = (l: Locale) => tpl.translations[l] ?? '';
    setDrafts((prev) => {
      const next = { ...prev };
      for (const l of locales) next[l] = { subject: tpl.subjects[l] ?? '', body: body(l) };
      return next;
    });
    if (!body(tab)) setTab(locales.find((l) => body(l)) ?? tab);
    // Ranking only: a count that missed a tick costs nobody the mail.
    void fetch(`/api/message-templates/${id}/use`, { method: 'POST' }).catch(() => {});
  };

  // Asked for by id, and only for a relation the caller actually has — the
  // server's scope answers, so a stale or foreign id simply prefills nothing.
  // Not read off the loaded page: the relation may sit on any page (#1438).
  useEffect(() => {
    if (!prefillRelation) return;
    let cancelled = false;
    fetch(`/api/mentorship?${new URLSearchParams({ view: 'recipients', relation: prefillRelation })}`)
      .then((r) => (r.ok ? r.json() : { recipients: [] }))
      .then((data) => {
        const row = ((data.recipients ?? []) as Relation[]).find((r) => r.id === prefillRelation);
        if (cancelled || !row) return;
        setSelected({ [row.id]: row });
        if (prefillTemplate && (TEMPLATE_KEYS as readonly string[]).includes(prefillTemplate)) {
          applyTemplate(prefillTemplate);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [prefillRelation, prefillTemplate, applyTemplate]);

  // The people ticked on the mentee list (`?picked=1`). Only who has a running
  // pair can be written to here; the others are counted, never dropped unseen.
  const picked = params.get('picked') === '1';
  const [notPaired, setNotPaired] = useState(0);
  useEffect(() => {
    const ids = picked ? readKept<string[]>(PICKED_RECIPIENTS) : null;
    if (!ids || ids.length === 0) return;
    let cancelled = false;
    void loadJson<{ recipients?: Relation[] }>('/api/mentorship?view=recipients&all=1&status=ACTIVE').then((got) => {
      if (cancelled) return;
      if (got.state !== 'ok') { toast(t.common.error, 'error'); return; }
      // Ticked as people (the mentee list) or as pairs (the mentorship list).
      const all = got.data.recipients ?? [];
      const rows = new Map(ids.flatMap((id) => { const r = all.find((one) => one.mentee.id === id || one.id === id); return r ? [[id, r] as const] : []; }));
      setSelected((prev) => ({ ...prev, ...Object.fromEntries([...rows.values()].map((r) => [r.id, r])) }));
      setNotPaired(ids.filter((id) => !rows.has(id)).length);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once, on arrival
  }, [picked]);

  const patchDraft = (patch: Partial<EmailDraft>) =>
    setDrafts((prev) => ({ ...prev, [tab]: { ...prev[tab], ...patch } }));

  const aiFailure = (code: string | undefined) => {
    const A = t.messages.ai;
    return code === 'feature_locked' ? t.organizations.featureLocked
      : code === 'consent_required' ? A.consentRequired
      : code === 'quota_exceeded' ? A.quotaExceeded
      : code === 'disabled' ? A.aiOff
        : code === 'provider_error' ? A.providerError
          : code === 'not_configured' ? A.notConfigured
            : code === 'batch_too_large' ? t.mentorEmail.ai.tooMany.replace('{max}', String(BULK_DRAFT_MAX_RECIPIENTS))
              : A.failed;
  };
  const fillFromAi = (locale: Locale, draft: EmailDraft) => {
    setDrafts((prev) => ({ ...prev, [locale]: draft }));
    setTab(locale);
    setAiFilled({ locale, draft });
  };

  const draftBulk = async () => {
    setAiBusy(true);
    setAiError(null);
    try {
      const res = await fetch('/api/ai/bulk-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ purpose: aiPurpose.trim(), recipientCount: chosen.length, locale: tab }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setAiError(aiFailure(data.code)); return; }
      fillFromAi(tab, { subject: data.draft?.subject ?? '', body: data.draft?.body ?? '' });
    } catch {
      setAiError(aiFailure(undefined));
    } finally {
      setAiBusy(false);
    }
  };

  // The outcome note for the one relation this screen was opened for (#830):
  // grounded in that relation, written in the mentee's language.
  const outcomeRelation = prefillRelation && prefillTemplate?.startsWith('outcome') && chosen.length === 1 && chosen[0] === prefillRelation ? prefillRelation : null;
  const draftOutcome = async () => {
    if (!outcomeRelation) return;
    setAiBusy(true);
    setAiError(null);
    try {
      const res = await fetch(`/api/mentorship/${encodeURIComponent(outcomeRelation)}/ai-draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moment: 'outcome_note' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setAiError(aiFailure(data.code)); return; }
      const locale = (locales as readonly string[]).includes(data.locale) ? (data.locale as Locale) : tab;
      fillFromAi(locale, { subject: data.draft?.subject || drafts[locale].subject, body: data.draft?.body ?? '' });
    } catch {
      setAiError(aiFailure(undefined));
    } finally {
      setAiBusy(false);
    }
  };
  const aiUnedited = aiFilled !== null && aiFilled.locale === tab && drafts[tab].subject === aiFilled.draft.subject && drafts[tab].body === aiFilled.draft.body;
  const tooMany = chosen.length > BULK_DRAFT_MAX_RECIPIENTS;

  useUnsavedChanges(!sending && JSON.stringify(drafts) !== JSON.stringify(blankDrafts()));

  // One of the recipients, exactly as their mail will read: their language, their name.
  const first = chosen.length > 0 ? selected[chosen[0]] : undefined;
  const variants = Object.fromEntries(written.map((l) => [l, drafts[l]]));
  const canonical = canonicalEmail(variants);
  const sample = first && canonical ? resolveEmail(variants, canonical, first.mentee.preferredLanguage) : null;
  const filled = (text: string) => fillEmailPlaceholders(text, { name: first?.mentee.fullName, company: first?.company?.name, sender: session?.user.name });

  /** The same mail, for later: the server keeps it, and everybody ticked is in one request. */
  const plan = async () => {
    const when = new Date(sendAt);
    if (Number.isNaN(when.getTime())) return;
    const n = String(new Set(chosenRelations.map((r) => r.mentee.id)).size);
    if (!(await confirm({ message: interpolate(t.mentorEmail.confirmPlan, { n, when: formatDateTime(when, locale) }), confirmLabel: t.mentorEmail.plan, danger: false }))) return;
    setSending(true);
    setResult(null);
    try {
      const translations = Object.fromEntries(written.map((l) => [l, drafts[l]]));
      const res = await sendRequest('/api/mentor/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relationIds: chosenRelations.map((r) => r.id), translations, scheduledAt: when.toISOString() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setResult({ ok: false, text: apiFailure(res, data, t, { codes: { plan_time: t.mentorEmail.planTime } }) });
        return;
      }
      setResult({ ok: true, text: interpolate(t.mentorEmail.planned, { n: String(data?.recipients ?? n), when: formatDateTime(when, locale) }) });
      setDrafts(blankDrafts());
      setSelected({});
      setAllFor(null);
      setSendAt('');
      setPlans((v) => v + 1);
    } finally {
      setSending(false);
    }
  };

  const send = async () => {
    if (sendAt) return plan();
    if (chosen.length > 1 && !(await confirm({ message: interpolate(t.mentorEmail.confirmMany, { n: String(chosen.length) }), confirmLabel: t.mentorEmail.send, danger: false }))) return;
    setSending(true);
    setResult(null);
    try {
      const translations = Object.fromEntries(written.map((l) => [l, drafts[l]]));
      // In groups, so a large programme never rides on one long request. One
      // person's pairs stay together: the server sends each person one mail.
      const byPerson = [...chosenRelations].sort((a, b) => a.mentee.id.localeCompare(b.mentee.id));
      let sent = 0;
      for (let at = 0; at < byPerson.length; ) {
        let end = Math.min(at + SEND_GROUP, byPerson.length);
        while (end < byPerson.length && byPerson[end].mentee.id === byPerson[end - 1].mentee.id) end += 1;
        const res = await sendRequest('/api/mentor/email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ relationIds: byPerson.slice(at, end).map((r) => r.id), translations }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          // Who already has the mail is no longer ticked, so sending again reaches only the rest.
          const rest = byPerson.slice(at);
          setSelected(Object.fromEntries(rest.map((r) => [r.id, r])));
          setAllFor(null);
          const partly = sent > 0 ? ` ${interpolate(t.mentorEmail.partlySent, { n: String(sent), left: String(rest.length) })}` : '';
          setResult({ ok: false, text: apiFailure(res, data, t) + partly });
          return;
        }
        sent += data?.sent ?? 0;
        at = end;
      }
      setResult({ ok: true, text: t.mentorEmail.sentCount.replace('{n}', String(sent)) });
      setDrafts(blankDrafts());
      setSelected({});
      setAllFor(null);
    } finally {
      setSending(false);
    }
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.mentorEmail.title}</h1>
        <p className="text-gray-500 mt-1">{t.mentorEmail.subtitle}</p>
      </div>

      {result && (
        <div role={result.ok ? 'status' : 'alert'} data-testid="email-result" className={`mb-4 p-3 border rounded-lg text-sm ${result.ok ? 'bg-green-50 border-green-200 text-green-700' : 'bg-red-50 border-red-200 text-red-700'}`}>{result.text}</div>
      )}

      <PlannedEmails
        changed={plans}
        onCancelled={(content) => {
          // The text comes back unless something else is being written.
          const back = !!content && locales.every((l) => !drafts[l].subject.trim() && !drafts[l].body.trim());
          if (back) {
            const variants = Object.keys(content.variants).length > 0 ? content.variants : { [locale]: content.canonical };
            setDrafts({ ...blankDrafts(), ...variants });
          }
          toast(back ? t.mentorEmail.planCancelledBack : t.mentorEmail.planCancelled, 'success');
        }}
      />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>{t.mentorEmail.recipients} ({chosen.length}/{total})</CardTitle>
          </CardHeader>
          {notPaired > 0 && (
            <p role="status" className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200" data-testid="email-not-paired">
              {interpolate(t.mentorEmail.notPaired, { n: String(notPaired) })}
            </p>
          )}
          {failedPage !== null && <LoadErrorLine onRetry={() => void load(failedPage)} testId="email-recipients-load-error" />}
            <div className="space-y-1">
              <div className="mb-2 flex flex-wrap gap-2">
                <select
                  aria-label={t.mentorEmail.pairs}
                  data-testid="email-pairs-filter"
                  value={pairs}
                  onChange={(e) => setPairs(e.target.value as PairFilter)}
                  className="min-w-full flex-1 sm:min-w-0 lg:min-w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="ACTIVE">{t.mentorEmail.pairsRunning}</option>
                  <option value="COMPLETED">{t.mentorEmail.pairsEnded}</option>
                  <option value="ALL">{t.mentorEmail.pairsAll}</option>
                </select>
                {programOptions.items.length > 0 && (
                  <select
                    aria-label={t.mentorEmail.program}
                    data-testid="email-program-filter"
                    value={program}
                    onChange={(e) => setProgram(e.target.value)}
                    className="min-w-full flex-1 sm:min-w-0 lg:min-w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm"
                  >
                    <option value="">{t.mentorEmail.program}: {t.mentorEmail.programAll}</option>
                    {programOptions.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                )}
              </div>
              <OptionsError of={[programOptions]} testId="email-program-error" />
              <input
                type="search"
                data-testid="email-recipient-search"
                aria-label={t.mentorEmail.searchRecipients}
                placeholder={t.mentorEmail.searchRecipients}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="mb-2 w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
              />
              <label className="flex items-center gap-2 text-sm font-medium pb-2 border-b border-gray-100">
                <input
                  type="checkbox"
                  data-testid="email-recipient-select-all"
                  checked={allChecked}
                  disabled={total === 0}
                  onChange={(e) => toggleAll(e.target.checked)}
                />
                {t.mentorEmail.selectAll} ({total})
              </label>
              {total === 0 && !listLoading && failedPage === null && (
                <p className="py-2 text-sm text-gray-500 dark:text-gray-400">{narrowed ? t.a11y.noResultsShown : t.mentor.noMenteesAssigned}</p>
              )}
              {relations.map((r) => (
                <label key={r.id} className="flex items-center gap-2 text-sm py-1">
                  <input
                    type="checkbox"
                    checked={!!selected[r.id]}
                    onChange={pick(r.id)}
                  />
                  <span className="truncate">{r.mentee.fullName}</span>
                  {/* Clicking the NAME here ticks the box, so the card hangs off
                      its own icon instead — the selection gesture is untouched
                      and the card still opens on hover/tap/focus (#1166). */}
                  <PersonHoverCard
                    personId={r.mentee.id}
                    name={r.mentee.fullName}
                    role="MENTEE"
                    className="no-underline inline-flex h-6 w-6 shrink-0 items-center justify-center"
                  >
                    <UserRound className="h-3.5 w-3.5 text-gray-400 hover:text-blue-600" aria-hidden />
                  </PersonHoverCard>
                  <LanguageBadge language={r.mentee.preferredLanguage} className="ml-auto" />
                </label>
              ))}
              {relations.length < total && (
                <button
                  type="button"
                  data-testid="email-recipient-more"
                  disabled={listLoading}
                  onClick={() => load(page + 1)}
                  className="mt-2 w-full rounded-lg border border-dashed border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-600 hover:border-blue-300 hover:text-blue-700 disabled:opacity-60"
                >
                  {t.board.loadMore.replace('{shown}', String(relations.length)).replace('{total}', String(total))}
                </button>
              )}
            </div>
          {breakdown.length > 0 && (
            <div
              data-testid="recipient-languages"
              className="mt-3 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3 text-xs text-gray-500"
            >
              <span>{t.languageBadge.recipients}</span>
              {breakdown.map(({ locale, count }) => (
                <span key={locale} className="inline-flex items-center gap-1">
                  <LanguageBadge language={locale} />
                  <span>×{count}</span>
                </span>
              ))}
            </div>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t.mentorEmail.compose}</CardTitle>
          </CardHeader>
          <div className="space-y-4">
            <div className="rounded-lg border border-violet-200 bg-violet-50 p-3 dark:border-violet-900" data-testid="bulk-draft-panel">
              <p className="mb-2 inline-flex items-center gap-1.5 text-sm font-medium text-violet-800">
                <Sparkles className="h-4 w-4" aria-hidden /> {t.mentorEmail.ai.title}
              </p>
              {outcomeRelation ? (
                <Button type="button" size="sm" variant="outline" onClick={() => void draftOutcome()} loading={aiBusy} data-testid="outcome-ai-draft">
                  {t.mentorEmail.ai.outcomeDraft}
                </Button>
              ) : (
                <>
                  <Input
                    label={t.mentorEmail.ai.purpose}
                    value={aiPurpose}
                    onChange={(e) => setAiPurpose(e.target.value)}
                    placeholder={t.mentorEmail.ai.purposePlaceholder}
                    maxLength={500}
                    data-testid="bulk-draft-purpose"
                  />
                  <p className="mt-1.5 text-xs text-violet-800" data-testid="bulk-draft-cost">
                    {chosen.length === 0
                      ? t.mentorEmail.ai.noRecipients
                      : tooMany
                        ? t.mentorEmail.ai.tooMany.replace('{max}', String(BULK_DRAFT_MAX_RECIPIENTS))
                        : t.mentorEmail.ai.cost.replace('{n}', String(chosen.length))}
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="mt-2"
                    onClick={() => void draftBulk()}
                    loading={aiBusy}
                    disabled={chosen.length === 0 || tooMany || aiPurpose.trim().length < 3}
                    data-testid="bulk-draft-button"
                  >
                    {t.mentorEmail.ai.draft}
                  </Button>
                </>
              )}
              {aiError && <p className="mt-2 text-xs text-red-600" role="alert" data-testid="bulk-draft-error">{aiError}</p>}
            </div>
            <div>
              <label htmlFor="email-template" className="block text-sm font-medium text-gray-700 mb-1">{t.mentorEmail.template}</label>
              <select
                id="email-template"
                defaultValue=""
                data-testid="email-template-select"
                onChange={(e) => {
                  const own = e.target.value.startsWith('own:');
                  if (own) applyOwnTemplate(e.target.value.slice(4));
                  else if (e.target.value) applyTemplate(e.target.value);
                  e.target.value = '';
                }}
                className="block w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
              >
                <option value="">{t.mentorEmail.templatePlaceholder}</option>
                {ownTemplates.items.length > 0 && (
                  <optgroup label={t.mentorEmail.ownTemplates}>
                    {ownTemplates.items.map((tpl) => (
                      <option key={tpl.id} value={`own:${tpl.id}`}>
                        {templatePreview(tpl.subjects[locale] ?? Object.values(tpl.subjects)[0] ?? resolveMessageTemplateText(tpl, locale), 60)}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label={t.mentorEmail.builtInTemplates}>
                  {TEMPLATE_KEYS.map((k) => (
                    <option key={k} value={k}>{(t.emailTemplates as Record<string, { label: string }>)[k]?.label ?? k}</option>
                  ))}
                </optgroup>
              </select>
              <OptionsError of={[ownTemplates]} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-gray-700">{t.mentorEmail.languages}</span>
              <div className="flex gap-1" role="tablist" onKeyDown={tabKeys}>
                {locales.map((l) => (
                  <button
                    key={l}
                    type="button"
                    role="tab"
                    aria-selected={tab === l}
                    tabIndex={tab === l ? 0 : -1}
                    data-testid={`email-tab-${l}`}
                    data-filled={isWritten(drafts[l]) ? 'true' : 'false'}
                    onClick={() => setTab(l)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold uppercase ${
                      tab === l
                        ? 'bg-blue-600 text-white'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:!bg-gray-800 dark:!text-gray-300'
                    }`}
                  >
                    {l}
                    <span
                      aria-hidden
                      className={`h-1.5 w-1.5 rounded-full ${
                        isWritten(drafts[l])
                          ? tab === l ? 'bg-white' : 'bg-green-500'
                          : 'bg-transparent border border-current opacity-40'
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>
            <Input
              label={t.mentorEmail.subject}
              data-testid="email-subject"
              value={drafts[tab].subject}
              onChange={(e) => patchDraft({ subject: e.target.value })}
            />
            <div>
              <label htmlFor="targeted-email-composer-message" className="block text-sm font-medium text-gray-700 mb-1">{t.mentorEmail.message}</label>
              <Textarea id="targeted-email-composer-message"
                rows={8}
                aria-label={t.mentorEmail.message}
                data-testid="email-body"
                value={drafts[tab].body}
                onChange={(e) => patchDraft({ body: e.target.value })}
                maxLength={10000}
                showCounter
              />
            </div>
            {aiUnedited && (
              <p className="text-xs text-violet-700" data-testid="email-ai-draft-badge">✨ {t.mentorEmail.ai.draftBadge}</p>
            )}
            {/* Which of the ticked recipients this actually covers, and who
                falls back — the sender should not have to cross-reference the
                recipient list against the tabs by hand. */}
            {written.length > 0 && (
              <p data-testid="email-language-coverage" className="text-xs text-gray-500">
                {t.mentorEmail.writtenIn.replace('{langs}', written.map((l) => l.toUpperCase()).join(', '))}
                {breakdown.some(({ locale: l }) => !written.includes(l)) &&
                  ` ${t.mentorEmail.fallbackTo.replace('{lang}', (written[0] ?? '').toUpperCase())}`}
              </p>
            )}
            {first && sample && (
              <details className="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-700" data-testid="email-preview">
                <summary className="cursor-pointer font-medium text-gray-700 dark:text-gray-200">{interpolate(t.mentorEmail.preview, { name: first.mentee.fullName })}</summary>
                <p className="mt-2 font-semibold text-gray-900 dark:text-gray-100">{filled(sample.subject)}</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-gray-700 dark:text-gray-300">{filled(sample.body)}</p>
              </details>
            )}
            <Input
              type="datetime-local"
              label={t.mentorEmail.later}
              hint={t.mentorEmail.laterHint}
              data-testid="email-send-at"
              value={sendAt}
              min={`${localDayFromToday(0)}T00:00`}
              onChange={(e) => setSendAt(e.target.value)}
            />
            {/* A mentor may not read the organization's own announcements. */}
            {byProgram && <PlannedThatDay at={sendAt} />}
            <Button onClick={send} loading={sending} disabled={chosen.length === 0 || written.length === 0} data-testid="email-send">
              {sendAt ? t.mentorEmail.plan : t.mentorEmail.send}
            </Button>
            <StillMissing
              of={[
                [t.mentorEmail.recipients, chosen.length === 0],
                [t.mentorEmail.subject, written.length === 0 && !drafts[tab].subject.trim()],
                [t.mentorEmail.message, written.length === 0 && !drafts[tab].body.trim()],
              ]}
            />
          </div>
        </Card>
      </div>
    </div>
  );
}
