'use client';

import { ReachLink } from '@/components/ui/ReachLink';
import { useRangePick, withRows } from '@/lib/rangePick';
import { STICKY_BAR } from '@/components/ui/stickyBar';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { ExportCsvLink } from '@/components/admin/ExportCsvLink';
import { useListState } from '@/lib/useListState';
import { knownValue } from '@/lib/listUrlState';
import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useMay } from '@/lib/adminTierClient';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { useLocale, useT } from '@/i18n/client';
import { isLocale } from '@/i18n/config';
import { intlLocaleFor } from '@/lib/intlLocale';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { ConvertInquiryModal, type ConvertibleInquiry } from '@/components/admin/ConvertInquiryModal';
import { useVertical } from '@/lib/verticalClient';
import { Building2, Mail, Phone, Network, UserPlus, Kanban, Reply } from 'lucide-react';
import { ContactForgetForm } from '@/components/ContactForgetForm';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';
import { startWizardFromInquiry } from '@/lib/orgWizardDraft';
import { inquiryReplyHref, type InquiryReplyTexts } from '@/lib/inquiryReply';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { OptionsError } from '@/components/ui/OptionsError';
import { useStaffOptions } from '@/lib/useOptions';
import { useSession } from 'next-auth/react';
import { IN_APP_REQUEST_REFERRER, isSelfSignupRecord } from '@/lib/inquiryPlan';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { NoMatches } from '@/components/ui/NoMatches';
import { ListCapNote } from '@/components/ui/ListCapNote';
import { recordChanged } from '@/lib/recordChange';
import { interpolate } from '@/lib/interpolate';
import { useToast } from '@/components/ui/Toast';

interface InquiryRow {
  id: string;
  companyName: string;
  contactName: string;
  email: string;
  phone: string | null;
  openRoles: string | null;
  message: string | null;
  locale: string | null;
  status: 'NEW' | 'CONTACTED' | 'CLOSED';
  createdAt: string;
  /** How many requests this address sent before this one. */
  earlier: number;
  handledAt: string | null;
  handledBy: { fullName: string } | null;
  // Set once the enquiry has been converted into a Company + an invited COMPANY
  // login (#1863). The enquiry stays in the list either way — it is the record
  // of where the relationship came from — but it links to what it became instead
  // of offering to create a second one.
  convertedAt: string | null;
  convertedCompany: { id: string; name: string } | null;
  /** Linked on this screen just now, to a company that was on file. */
  linked?: boolean;
  // MARKETING: the lead it became, by the lead person's id, and who has it.
  lead: { id: string; owner: string } | null;
  // The MARKETING demo form (#2569).
  marketplaces: string | null;
  marketingOptInRequested: boolean | null;
  marketingOptInConfirmedAt: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  referrer: string | null;
  entryPath: string | null;
  /** The call the sender picked on the website. */
  call: { state: 'asked' | 'booked'; at: string } | null;
  // Asks for an organization of their own (the programme form), not for interns to hire.
  program: boolean;
}

const STATUS_TABS = ['NEW', 'CONTACTED', 'CLOSED', 'ALL'] as const;
const STATUS_VARIANT: Record<string, 'warning' | 'info' | 'success'> = {
  NEW: 'warning',
  CONTACTED: 'info',
  CLOSED: 'success',
};

// Where a company enquiry goes to be answered (#1104). The enquiry is stored
// rather than only emailed precisely so this screen can show what is still
// unanswered.
export default function CompanyInquiriesPage() {
  const t = useT();
  const write = useAdminWrite();
  const toast = useToast();
  const a = t.companyInquiriesAdmin;
  const uiLocale = useLocale();
  const router = useRouter();
  // In the address (docs/lists.md).
  const { values, set } = useListState({ status: 'NEW', search: '', letter: '' });
  const search = values.search.trim();
  // A postal campaign's code: only the requests its letter brought in.
  const letter = values.letter.trim();
  const statusFilter = knownValue(values.status, STATUS_TABS, 'NEW');
  const [rows, setRows] = useState<InquiryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [converting, setConverting] = useState<ConvertibleInquiry | null>(null);
  // MARKETING (#2569): "convert" places the request on the pipeline — an
  // account, a lead and a funnel record — in one call, so there is no form to
  // fill in, only the outcome to show on the row.
  const isMarketing = useVertical() === 'MARKETING';
  const [placing, setPlacing] = useState<string | null>(null);
  const [placeResult, setPlaceResult] = useState<Record<string, { ok: boolean; text: string; companyId?: string }>>({});
  // Who gets the lead: the org's default owner, else the admin who adds it. The
  // same fallback the server applies; only another pick is sent.
  const { data: session } = useSession();
  const [defaultOwnerId, setDefaultOwnerId] = useState<string | null>(null);
  const [ownerPick, setOwnerPick] = useState<Record<string, string>>({});
  const staff = useStaffOptions(isMarketing);
  const fallbackOwner = defaultOwnerId ?? session?.user?.id ?? '';

  // Reply drafts by the language of the form, and the rows whose draft was opened here.
  const [replyTexts, setReplyTexts] = useState<Record<string, InquiryReplyTexts | undefined>>({});
  const [replyOpened, setReplyOpened] = useState<Record<string, boolean>>({});

  const [origins, setOrigins] = useState<{ name: string; count: number }[]>([]);
  const [entryPages, setEntryPages] = useState<{ path: string; count: number }[]>([]);
  const [hasPublicForm, setHasPublicForm] = useState(true);
  const [canOpenOrganization, setCanOpenOrganization] = useState(false);
  const [limit, setLimit] = useState(100);
  const [hasMore, setHasMore] = useState(false);
  const [elsewhere, setElsewhere] = useState<Record<string, number>>({});
  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    // More rows are added under the ones on screen, which stay where they are.
    if (limit === 100) setLoading(true);
    const qs = `?limit=${limit}${statusFilter === 'ALL' ? '' : `&status=${statusFilter}`}${search ? `&search=${encodeURIComponent(search)}` : ''}${letter ? `&letter=${encodeURIComponent(letter)}` : ''}`;
    const got = await loadJson<{ items?: InquiryRow[]; hasMore?: boolean; elsewhere?: Record<string, number>; replyTexts?: Record<string, InquiryReplyTexts>; defaultOwnerId?: string | null; hasPublicForm?: boolean; canOpenOrganization?: boolean; entryPages?: { path: string; count: number }[]; origins?: { name: string; count: number }[] }>(`/api/admin/company-inquiries${qs}`);
    if (!isLatest()) return;
    setFailed(got.state !== 'ok');
    if (got.state === 'ok') {
      setRows(got.data.items ?? []);
      setReplyTexts(got.data.replyTexts ?? {});
      setEntryPages(got.data.entryPages ?? []);
      setOrigins(got.data.origins ?? []);
      setHasMore(Boolean(got.data.hasMore));
      setElsewhere(got.data.elsewhere ?? {});
      setDefaultOwnerId(got.data.defaultOwnerId ?? null);
      setHasPublicForm(got.data.hasPublicForm !== false);
      setCanOpenOrganization(got.data.canOpenOrganization === true);
    }
    setLoading(false);
  }, [statusFilter, search, letter, limit, beginRequest]);

  // A typed search waits for a pause, everything else loads at once.
  useEffect(() => {
    if (!search) { void load(); return; }
    const timer = setTimeout(() => void load(), 250);
    return () => clearTimeout(timer);
  }, [load, search]);

  const setStatus = async (row: InquiryRow, status: InquiryRow['status'], undoing = false) => {
    const { id, status: expectedStatus } = row;
    const res = await write('/api/admin/company-inquiries', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status, expectedStatus }),
    });
    // 409: a colleague took it in the meantime, so the list shows that.
    if (res.ok || res.status === 409) {
      await load();
      recordChanged();
    }
    // The row has usually left the tab: say where it went, and offer the way back.
    if (res.ok) {
      const label = a.status[status.toLowerCase() as 'new' | 'contacted' | 'closed'];
      toast(interpolate(a.movedNote, { name: row.companyName, status: label }), 'success',
        undoing ? undefined : { label: a.undo, onClick: () => void latestSetStatus.current({ ...row, status }, expectedStatus, true) });
    }
  };
  // "Undo" is pressed later, maybe on another tab of the list: it must reload that one.
  const latestSetStatus = useRef(setStatus);
  useEffect(() => { latestSetStatus.current = setStatus; });

  // Several at once, where all of them have the status of the open tab.
  const [picked, setPicked] = useState<string[]>([]);
  const picking = useMay('company.write') && (statusFilter === 'NEW' || statusFilter === 'CONTACTED');
  const pickable = rows.filter((r) => r.status === statusFilter).map((r) => r.id);
  const ticked = picked.filter((id) => pickable.includes(id));
  const pick = useRangePick(pickable, (rows, on) => setPicked(withRows(ticked, rows, on)));
  const [moving, setMoving] = useState(false);
  const moveAll = async (ids: string[], expectedStatus: InquiryRow['status'], status: InquiryRow['status'], undoing = false) => {
    setMoving(true);
    const res = await write('/api/admin/company-inquiries/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids, status, expectedStatus }),
    });
    setMoving(false);
    if (!res.ok) return;
    const { changed } = (await res.json()) as { changed: string[] };
    setPicked([]);
    await latestLoad.current();
    recordChanged();
    const label = a.status[status.toLowerCase() as 'new' | 'contacted' | 'closed'];
    toast(interpolate(a.bulkMoved, { n: String(changed.length), status: label }), changed.length > 0 ? 'success' : 'error',
      undoing || changed.length === 0 ? undefined : { label: a.undo, onClick: () => void moveAll(changed, status, expectedStatus, true) });
  };
  // "Undo" may be pressed on another tab: that one is reloaded.
  const latestLoad = useRef(load);
  useEffect(() => { latestLoad.current = load; });

  const addToPipeline = async (r: InquiryRow) => {
    setPlacing(r.id);
    try {
      const res = await fetch(`/api/admin/company-inquiries/${r.id}/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ownerPick[r.id] ? { ownerId: ownerPick[r.id] } : {}),
      });
      const d = await res.json().catch(() => ({}));
      const c = a.convert;
      const text = res.ok
        ? c.leadDone.replace('{company}', d.companyName ?? r.companyName)
        : d.code === 'already_converted'
          ? d.companyName ? c.alreadyConverted.replace('{company}', d.companyName) : c.alreadyConvertedUnnamed
          : d.code === 'account_exists' || d.code === 'account_ambiguous' ? c.leadExists
          : d.code === 'contact_in_funnel' ? c.leadContactInFunnel
          : d.code === 'contact_is_user' ? c.leadContactIsUser
          : d.code === 'already_mentored' ? c.leadAlreadyMentored
          : d.code === 'in_progress' ? c.leadInProgress
          : d.code === 'invalid_owner' ? c.leadOwnerInvalid
          : d.code === 'invalid' ? c.leadInvalid
          : c.failed;
      if (res.ok) recordChanged();
      setPlaceResult((prev) => ({ ...prev, [r.id]: { ok: res.ok, text, companyId: !res.ok && typeof d.companyId === 'string' ? d.companyId : undefined } }));
      // Updated in place rather than reloaded: a converted request is CLOSED,
      // so a reload of the NEW tab would make the row vanish at the very
      // moment the admin wants to see what it became.
      if (res.ok && d.companyId) {
        setRows((prev) =>
          prev.map((x) =>
            x.id === r.id
              ? { ...x, status: 'CLOSED', convertedAt: new Date().toISOString(), convertedCompany: { id: d.companyId, name: d.companyName ?? r.companyName },
                  lead: d.leadId ? { id: d.leadId, owner: staff.items.find((o) => o.id === d.ownerId)?.fullName ?? '' } : null }
              : x,
          ),
        );
      }
    } catch {
      setPlaceResult((prev) => ({ ...prev, [r.id]: { ok: false, text: a.convert.failed } }));
    } finally {
      setPlacing(null);
    }
  };
  // A company already on file wrote again: the request goes to its account.
  const attach = async (r: InquiryRow, companyId: string) => {
    setPlacing(r.id);
    try {
      const res = await write(`/api/admin/company-inquiries/${r.id}/attach`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId }),
      });
      if (!res.ok) return;
      const d = (await res.json()) as { companyId: string; companyName: string; status: 'CLOSED' | null };
      setPlaceResult(({ [r.id]: _done, ...rest }) => rest);
      setRows((prev) =>
        prev.map((x) =>
          x.id === r.id ? { ...x, status: d.status ?? x.status, convertedAt: new Date().toISOString(), convertedCompany: { id: d.companyId, name: d.companyName }, linked: true } : x,
        ),
      );
    } finally {
      setPlacing(null);
    }
  };
  useFilterAnnouncement(!loading && !failed && (search || letter) ? resultCountMessage(t.a11y, rows.length) : null);
  const hasUnowned = isMarketing && !loading && !defaultOwnerId && rows.some((r) => !r.convertedCompany && r.status !== 'CLOSED');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <h1 className="text-2xl font-bold text-gray-900">{a.title}</h1>
          <p className="text-gray-500 mt-1">{a.subtitle}</p>
        </div>
        <ExportCsvLink
          dataset="company-inquiries"
          qs={new URLSearchParams({ ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}), ...(search ? { search } : {}), ...(letter ? { letter } : {}) }).toString()}
        />
      </div>

      {hasUnowned && (
        <p data-testid="inquiries-unowned-hint" className="text-sm bg-amber-50 text-amber-800 border border-amber-200 rounded-lg px-4 py-3">
          {a.unownedHint}{' '}
          <Link href="/admin/settings?tab=sales#default-lead-owner" className="font-medium underline">{a.unownedAction}</Link>
        </p>
      )}

      {origins.length > 0 && (
        <p className="break-words text-sm text-gray-600" data-testid="inquiries-origins">
          {a.origins} {origins.map((o) => `${o.name} (${o.count})`).join(', ')}
        </p>
      )}
      {entryPages.length > 0 && (
        <p className="break-words text-sm text-gray-600" data-testid="inquiries-entry-pages">
          {a.entryPages} {entryPages.map((e) => `${e.path} (${e.count})`).join(', ')}
        </p>
      )}

      <input
        type="search"
        data-testid="company-inquiries-search"
        value={values.search}
        onChange={(e) => set({ search: e.target.value })}
        aria-label={a.searchPlaceholder}
        placeholder={a.searchPlaceholder}
        maxLength={200}
        className="block w-full sm:w-96 rounded-lg border border-gray-300 dark:border-gray-700 dark:bg-gray-900 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
      />

      {letter && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-700 dark:text-gray-300" data-testid="inquiries-letter">
          {interpolate(a.fromLetter, { code: letter })}
          <Button variant="ghost" size="sm" onClick={() => set({ letter: '' })} data-testid="inquiries-letter-clear">{a.allRequests}</Button>
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {STATUS_TABS.map((s) => (
          <button
            key={s}
            onClick={() => set({ status: s })}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              statusFilter === s ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            {a.status[s.toLowerCase() as 'new' | 'contacted' | 'closed' | 'all']}
          </button>
        ))}
      </div>

      {loading ? (
        <SkeletonRows rows={4} />
      ) : failed ? (
        <LoadErrorCard onRetry={() => void load()} />
      ) : rows.length === 0 && (search || letter) ? (
        <NoMatches
          onClear={() => set({ search: '', letter: '', status: 'ALL' })}
          elsewhere={(['NEW', 'CONTACTED', 'CLOSED'] as const).map((s) => ({
            key: s, label: a.status[s.toLowerCase() as 'new' | 'contacted' | 'closed'], count: elsewhere[s] ?? 0, onOpen: () => set({ status: s }),
          }))}
        />
      ) : rows.length === 0 ? (
        <EmptyState testId="company-inquiries" icon={Building2} title={statusFilter === 'NEW' ? a.emptyTitle : a.emptyOther} body={hasPublicForm ? a.emptyBody : a.emptyNoForm} />
      ) : (
        <div className="space-y-4" data-testid="company-inquiries-list">
          {picking && pickable.length > 1 && (
            <div className={`flex flex-wrap items-center gap-3 text-sm ${ticked.length > 0 ? STICKY_BAR : ''}`} data-testid="inquiries-bulk-bar">
              <label className="flex min-h-11 items-center gap-2 text-gray-600 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={ticked.length === pickable.length}
                  onChange={() => setPicked(ticked.length === pickable.length ? [] : pickable)}
                  data-testid="inquiries-select-all"
                />
                {a.selectAll}
              </label>
              {ticked.length > 0 && (
                <>
                  <span className="text-gray-600 dark:text-gray-300">{interpolate(a.selected, { n: String(ticked.length) })}</span>
                  {statusFilter === 'NEW' && (
                    <Button size="sm" variant="outline" loading={moving} onClick={() => void moveAll(ticked, 'NEW', 'CONTACTED')} data-testid="inquiries-bulk-contacted">{a.markContacted}</Button>
                  )}
                  <Button size="sm" variant="outline" loading={moving} onClick={() => void moveAll(ticked, statusFilter as InquiryRow['status'], 'CLOSED')} data-testid="inquiries-bulk-close">{a.markClosed}</Button>
                </>
              )}
            </div>
          )}
          {rows.map((r) => (
            <Card key={r.id}>
              <CardHeader className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="min-w-0">
                  <CardTitle className="flex items-center gap-2 flex-wrap">
                    {picking && pickable.length > 1 && pickable.includes(r.id) && (
                      <input
                        type="checkbox"
                        aria-label={r.companyName}
                        checked={ticked.includes(r.id)}
                        onChange={pick(r.id)}
                        data-testid={`inquiry-pick-${r.id}`}
                      />
                    )}
                    {r.companyName}
                    <Badge variant={STATUS_VARIANT[r.status]}>
                      {a.status[r.status.toLowerCase() as 'new' | 'contacted' | 'closed']}
                    </Badge>
                    {isMarketing && !r.convertedCompany && r.status !== 'CLOSED' && (
                      <Badge variant="warning" data-testid={`inquiry-unowned-${r.id}`}>{a.unowned}</Badge>
                    )}
                  </CardTitle>
                  <p className="text-sm text-gray-500 mt-1">
                    {r.contactName} · <RelativeTime date={r.createdAt} />
                    {r.handledBy ? ` · ${a.handledBy.replace('{name}', r.handledBy.fullName)}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3 flex-wrap sm:justify-end">
                  {/* The first thing a new request needs is an answer. Opens the
                      admin's own mail program; nothing is sent from here. */}
                  {r.status === 'NEW' && !r.email.endsWith('@erased.local') && (
                    <a
                      href={inquiryReplyHref((r.locale && replyTexts[r.locale]) || { subject: a.replySubject, body: a.replyBody }, r)}
                      onClick={() => setReplyOpened((prev) => ({ ...prev, [r.id]: true }))}
                      data-testid={`inquiry-reply-${r.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
                    >
                      <Reply className="h-4 w-4" aria-hidden="true" />
                      {a.reply}
                    </a>
                  )}
                  {/* Offered on every enquiry that has not been converted yet,
                      including a manually closed one: a lead that went cold and
                      came back is exactly the case where somebody would
                      otherwise re-key it by hand on three screens. A converted
                      enquiry gets the link below instead, and the server refuses
                      a second conversion regardless of what this renders. */}
                  {!r.convertedCompany && isMarketing && staff.items.length > 1 && (
                    <select
                      aria-label={a.convert.leadOwner}
                      value={ownerPick[r.id] ?? fallbackOwner}
                      onChange={(e) => setOwnerPick((prev) => ({ ...prev, [r.id]: e.target.value }))}
                      data-testid={`inquiry-owner-${r.id}`}
                      className="max-w-[12rem] rounded-lg border border-gray-300 px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-800"
                    >
                      {staff.items.map((o) => (
                        <option key={o.id} value={o.id}>{o.fullName}</option>
                      ))}
                    </select>
                  )}
                  {!r.convertedCompany && isMarketing && (
                    <button
                      onClick={() => addToPipeline(r)}
                      disabled={placing === r.id}
                      data-testid={`convert-inquiry-${r.id}`}
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline disabled:opacity-50"
                    >
                      <Kanban className="h-4 w-4" />
                      {placing === r.id ? a.convert.leadAdding : a.convert.leadAction}
                    </button>
                  )}
                  {/* A programme becomes an organization with its sender as the
                      administrator; "convert" would make it a company that
                      hires in ours. */}
                  {r.program && canOpenOrganization && !r.convertedCompany && r.status !== 'CLOSED' && (
                    <button
                      onClick={() => {
                        startWizardFromInquiry(r, isLocale(r.locale) ? r.locale : null);
                        router.push('/admin/organizations/new');
                      }}
                      data-testid={`inquiry-open-organization-${r.id}`}
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline"
                    >
                      <Network className="h-4 w-4" aria-hidden="true" />
                      {a.openOrganization}
                    </button>
                  )}
                  {!r.convertedCompany && !isMarketing && !(r.program && canOpenOrganization) && (
                    <button
                      onClick={() => setConverting({ id: r.id, companyName: r.companyName, contactName: r.contactName, email: r.email })}
                      data-testid={`convert-inquiry-${r.id}`}
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline"
                    >
                      <UserPlus className="h-4 w-4" />
                      {a.convert.action}
                    </button>
                  )}
                  {r.status !== 'CONTACTED' && !(r.convertedCompany && r.status === 'CLOSED') && (
                    <button onClick={() => setStatus(r, 'CONTACTED')} className="text-sm text-blue-600 hover:underline">
                      {a.markContacted}
                    </button>
                  )}
                  {r.status !== 'CLOSED' && (
                    <button onClick={() => setStatus(r, 'CLOSED')} className="text-sm text-gray-500 hover:underline">
                      {a.markClosed}
                    </button>
                  )}
                </div>
              </CardHeader>
              <div className="px-6 pb-6 space-y-2 text-sm">
                {/* The mail program cannot tell us it was sent; without this the
                    request stays "new" and the dashboard keeps asking for it. */}
                {replyOpened[r.id] && r.status === 'NEW' && (
                  <p role="status" data-testid={`inquiry-reply-sent-${r.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-blue-50 px-3 py-2 text-blue-800">
                    {a.replySent}
                    <button type="button" onClick={() => setStatus(r, 'CONTACTED')} className="font-medium underline">
                      {a.markContacted}
                    </button>
                  </p>
                )}
                <p className="flex items-center gap-2 text-gray-700">
                  <Mail className="h-4 w-4 text-gray-400" />
                  <ReachLink kind="email" value={r.email} />
                </p>
                {/* DSGVO Art. 17 for a sender with no account (#2559); a
                    row already forgotten carries the tombstone address. */}
                {!r.email.endsWith('@erased.local') && (
                  <div data-testid={`inquiry-forget-${r.id}`}>
                    <ContactForgetForm email={r.email} onDone={load} />
                  </div>
                )}
                {r.earlier > 0 && !r.email.endsWith('@erased.local') && (
                  <button
                    type="button"
                    onClick={() => set({ search: r.email, status: 'ALL' })}
                    data-testid={`inquiry-earlier-${r.id}`}
                    className="block text-left text-blue-600 underline"
                  >
                    {a.earlier.replace('{n}', String(r.earlier))}
                  </button>
                )}
                {r.phone && (
                  <p className="flex items-center gap-2 text-gray-700">
                    <Phone className="h-4 w-4 text-gray-400" />
                    <ReachLink kind="phone" value={r.phone} />
                  </p>
                )}
                {isLocale(r.locale) && r.locale !== uiLocale && (
                  <p className="text-gray-700" data-testid={`inquiry-language-${r.id}`}>
                    <span className="text-gray-500">{a.language}:</span>{' '}
                    {new Intl.DisplayNames([uiLocale], { type: 'language' }).of(r.locale)}
                  </p>
                )}
                {r.convertedCompany && (
                  <p
                    data-testid={`inquiry-converted-${r.id}`}
                    className="flex flex-wrap items-center gap-2 bg-green-50 text-green-800 rounded-lg px-3 py-2"
                  >
                    <Building2 className="h-4 w-4" />
                    {r.referrer === IN_APP_REQUEST_REFERRER ? r.convertedCompany.name : (r.linked ? a.convert.attached : isMarketing ? a.convert.leadDone : isSelfSignupRecord(r) ? a.convert.selfSignup : a.convert.convertedTo).replace('{company}', r.convertedCompany.name)}
                    {r.lead?.owner && <span data-testid={`inquiry-lead-owner-${r.id}`}>{a.convert.leadOwner}: {r.lead.owner}</span>}
                    {r.lead && (
                      <Link href={`/admin/candidates/${r.lead.id}`} data-testid={`inquiry-open-lead-${r.id}`} className="font-medium text-blue-600 hover:underline">
                        {a.convert.openLead}
                      </Link>
                    )}
                    <Link href={`/admin/companies/${r.convertedCompany.id}`} className="text-blue-600 hover:underline">{a.convert.openCompany}</Link>
                  </p>
                )}
                {placeResult[r.id] && !placeResult[r.id].ok && (
                  <p data-testid={`inquiry-place-result-${r.id}`} className="text-sm bg-red-50 text-red-700 rounded-lg px-3 py-2">
                    {placeResult[r.id].text}
                    {placeResult[r.id].companyId && (
                      <>{' '}<Link href={`/admin/companies/${placeResult[r.id].companyId}`} className="font-medium underline">{a.convert.openCompany}</Link>{' '}
                        <button type="button" onClick={() => void attach(r, placeResult[r.id].companyId!)} disabled={placing === r.id} data-testid={`inquiry-attach-${r.id}`} className="font-medium underline disabled:opacity-50">
                          {placing === r.id ? a.convert.attaching : a.convert.attach}
                        </button></>
                    )}
                  </p>
                )}
                {r.call && (
                  <p className="text-gray-700" data-testid={`inquiry-call-${r.id}`}>
                    <span className="text-gray-500">{a.pickedCall[r.call.state]}:</span>{' '}
                    {new Date(r.call.at).toLocaleString(intlLocaleFor(uiLocale), { dateStyle: 'full', timeStyle: 'short' })}
                  </p>
                )}
                {r.marketplaces && <p className="text-gray-700"><span className="text-gray-500">{a.marketplaces}:</span> {r.marketplaces}</p>}
                {(r.utmSource || r.utmCampaign || (r.referrer && r.referrer !== IN_APP_REQUEST_REFERRER)) && (
                  <p className="text-gray-700" data-testid={`inquiry-source-${r.id}`}>
                    <span className="text-gray-500">{a.source}:</span>{' '}
                    {[r.utmSource, r.utmMedium, r.utmCampaign].filter(Boolean).join(' / ') || r.referrer}
                  </p>
                )}
                {r.entryPath && (
                  <p className="text-gray-700" data-testid={`inquiry-entry-${r.id}`}>
                    <span className="text-gray-500">{a.entryPage}:</span> {r.entryPath}
                  </p>
                )}
                {/* A single opt-in from a public form: shown as what it is — a request —
                    so nobody reads it as permission to mail (UWG §7(2) Nr. 2). */}
                {r.marketingOptInRequested && (
                  <p className="text-gray-500 text-xs" data-testid={`inquiry-optin-${r.id}`}>
                    {r.marketingOptInConfirmedAt ? a.marketingOptInConfirmed : a.marketingOptIn}
                  </p>
                )}
                {r.openRoles && <p className="text-gray-700"><span className="text-gray-500">{a.openRoles}:</span> {r.openRoles}</p>}
                {r.message && <p className="text-gray-600 whitespace-pre-wrap border-l-2 border-gray-200 pl-3">{r.message}</p>}
              </div>
            </Card>
          ))}
        </div>
      )}

      {converting && (
        <ConvertInquiryModal
          inquiry={converting}
          onClose={() => setConverting(null)}
          onConverted={() => { void load(); recordChanged(); }}
        />
      )}
      {isMarketing && <OptionsError of={[staff]} />}
      <ListCapNote hasMore={hasMore} limit={limit} step={100} onLimit={setLimit} />
    </div>
  );
}
