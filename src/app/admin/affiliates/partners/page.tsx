'use client';

import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Filter, MoreHorizontal, UserPlus } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { revealFocused } from '@/lib/revealFocused';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { EmptyState } from '@/components/ui/EmptyState';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { useToast } from '@/components/ui/Toast';
import { useLocale, useT } from '@/i18n/client';
import { formatMinorAmount } from '@/lib/money';
import { formatDate } from '@/lib/relativeTime';
import { interpolate } from '@/lib/interpolate';
import { AffiliateTabs } from '../AffiliateTabs';
import { PartnerTermsDialog } from './PartnerTermsDialog';
import { AffiliateListToolbar, SortHeader, useAffiliateListQuery } from '@/components/affiliate/AffiliateListControls';
import { PARTNER_LIST, hasListFilter, listQueryParams } from '@/lib/affiliateListQueryRule';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { HelpTip } from '@/components/guidance/HelpTip';
import { affiliateGuideHref } from '@/lib/affiliateGuide';
import { sendRequest } from '@/lib/sendRequest';
import { adminFailure } from '@/lib/adminFailure';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';

// The programme's partners (docs/affiliate-module.md, #3116): list with totals,
// add a partner, suspend / reactivate / terminate, and reveal the payout IBAN for
// the transfer (audited). Every rule is the server's; this page only asks.
// A termination is a calendar date, stored as UTC midnight and shown in UTC.
// Status and search filters and the sort (#3539) live in the URL and are applied
// on the server, over every partner (the list is not paged).
//
// A table since #4020: every column sorts from its header, the status, account
// and payout-account columns filter from theirs, and a row's actions sit at its
// right end ("…" holds the rarer ones). Inviting is the toolbar's primary
// button (#4016) and opens a dialog; the code form stays under Advanced there.

type Status = 'ACTIVE' | 'SUSPENDED' | 'TERMINATED';
interface Row {
  id: string;
  code: string;
  displayName: string;
  contactEmail: string | null;
  status: Status;
  noticeEffectiveAt: string | null;
  hasAccount: boolean;
  createdAt: string;
  invitation: { sentAt: string; expired: boolean } | null;
  customers: number;
  totals: { PENDING: number; APPROVED: number; PAID: number };
  payoutIban: string | null;
}

const STATUS_VARIANT: Record<Status, 'success' | 'warning' | 'default'> = { ACTIVE: 'success', SUSPENDED: 'warning', TERMINATED: 'default' };

export default function AffiliatePartnersPage() {
  return (
    <Suspense fallback={<SkeletonRows rows={4} />}>
      <AffiliatePartners />
    </Suspense>
  );
}

function AffiliatePartners() {
  const t = useT();
  const L = t.affiliatePartners;
  const locale = useLocale();
  const toast = useToast();
  const A = t.affiliateList;
  const { query, set } = useAffiliateListQuery(PARTNER_LIST);
  const qs = listQueryParams(PARTNER_LIST, query).toString();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [canWrite, setCanWrite] = useState(false);
  const [failed, setFailed] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [form, setForm] = useState({ code: '', displayName: '', contactEmail: '' });
  const [issues, setIssues] = useState<Set<string>>(new Set());
  const [terminating, setTerminating] = useState<{ id: string; date: string } | null>(null);
  // The partner whose dated commission terms are open (#4075).
  const [termsFor, setTermsFor] = useState<{ id: string; name: string } | null>(null);
  const [revealed, setRevealed] = useState<Record<string, { iban: string; holder: string }>>({});
  // The register link of an invitation whose mail could not be sent, to pass on by hand.
  const [inviteLinks, setInviteLinks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  // Invite by address alone (#3963): the partner names itself and picks its code
  // on the registration form; the server makes a placeholder code meanwhile.
  const [emailInvite, setEmailInvite] = useState({ email: '', displayName: '' });
  const [emailIssues, setEmailIssues] = useState<Set<string>>(new Set());
  const [emailInviteLink, setEmailInviteLink] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);

  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    const res = await sendRequest(`/api/admin/affiliate/partners?${qs}`);
    if (!isLatest()) return;
    if (res.status === 403) {
      setForbidden(true);
      return;
    }
    if (!res.ok) {
      setFailed(true);
      return;
    }
    const body = await res.json();
    if (!isLatest()) return;
    setRows(body.partners);
    setCanWrite(Boolean(body.canWrite));
  }, [qs, beginRequest]);

  useEffect(() => {
    void load();
  }, [load]);

  const money = (minor: number) => formatMinorAmount(minor, 'EUR', locale);

  async function add() {
    setBusy(true);
    setIssues(new Set());
    try {
      const res = await sendRequest('/api/admin/affiliate/partners', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(L.added);
        setForm({ code: '', displayName: '', contactEmail: '' });
        setInviting(false);
        await load();
      } else if (body.code === 'code_taken') {
        setIssues(new Set(['code']));
        toast(L.codeTaken, 'error');
      } else if (body.code === 'invalid_input') {
        setIssues(new Set(body.issues));
        toast(L.invalid, 'error');
      } else toast(adminFailure(res, body, t, { fallback: L.failed }), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function inviteByEmail() {
    setBusy(true);
    setEmailIssues(new Set());
    setEmailInviteLink(null);
    try {
      const res = await sendRequest('/api/admin/affiliate/partners/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(emailInvite),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        setEmailInvite({ email: '', displayName: '' });
        if (body.inviteError) {
          const code = body.inviteError as keyof typeof L.inviteErrors;
          toast(code in L.inviteErrors ? L.inviteErrors[code] : adminFailure(res, body, t, { fallback: L.failed }), 'error');
        } else if (body.invitation?.emailSent) {
          toast(body.invitation.existingAccount ? L.invitedExisting : L.invited);
          setInviting(false);
        } else if (body.invitation?.registerUrl) setEmailInviteLink(body.invitation.registerUrl);
        await load();
      } else if (body.code === 'email_is_partner') {
        setEmailIssues(new Set(['email']));
        toast(L.emailIsPartner, 'error');
      } else if (body.code === 'email_taken' || body.code === 'account_has_partner') {
        setEmailIssues(new Set(['email']));
        toast(L.inviteErrors[body.code as 'email_taken' | 'account_has_partner'], 'error');
      } else if (body.code === 'invalid_input') {
        setEmailIssues(new Set(body.issues));
        toast(L.invalid, 'error');
      } else toast(adminFailure(res, body, t, { fallback: L.failed }), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function setState(id: string, status: Status, noticeEffectiveOn: string | null = null) {
    setBusy(true);
    try {
      const res = await sendRequest(`/api/admin/affiliate/partners/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, noticeEffectiveOn }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(L.saved);
        if (body.drift > 0) toast(interpolate(L.drift, { n: String(body.drift) }), 'error');
        setTerminating(null);
        await load();
      } else toast(body.code === 'invalid_transition' ? t.affiliatePayments.errors.invalid_transition : adminFailure(res, body, t, { fallback: L.failed }), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function invite(id: string) {
    setBusy(true);
    try {
      const res = await sendRequest(`/api/admin/affiliate/partners/${id}/invite`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        if (body.emailSent) toast(body.existingAccount ? L.invitedExisting : L.invited);
        else setInviteLinks({ ...inviteLinks, [id]: body.registerUrl });
        await load();
      } else {
        const code = body.code as keyof typeof L.inviteErrors | undefined;
        toast(code && code in L.inviteErrors ? L.inviteErrors[code] : adminFailure(res, body, t, { fallback: L.failed }), 'error');
      }
    } finally {
      setBusy(false);
    }
  }

  async function reveal(id: string) {
    const res = await sendRequest(`/api/admin/affiliate/partners/${id}/payout-details`);
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.details) setRevealed({ ...revealed, [id]: body.details });
    else toast(adminFailure(res, body, t, { fallback: L.failed }), 'error');
  }

  if (forbidden) return <p className="text-sm text-gray-600 dark:text-gray-400">{t.affiliateAdmin.noAccess}</p>;
  if (failed) return <LoadErrorCard onRetry={() => { setFailed(false); void load(); }} />;

  const T = L.table;
  const terminatingRow = terminating ? rows?.find((r) => r.id === terminating.id) ?? null : null;

  return (
    <div className="space-y-6">
      <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900 dark:text-gray-100">
        {t.affiliateAdmin.title}
        <HelpTip helpKey="affiliatePartners" moreHref={affiliateGuideHref('partners')} />
      </h1>
      <AffiliateTabs />
      {rows && !canWrite && <p className="text-sm text-gray-600 dark:text-gray-400">{L.readOnly}</p>}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <AffiliateListToolbar spec={PARTNER_LIST} query={query} set={set} searchLabel={A.searchPartners} resultCount={rows?.length ?? null} />
        </div>
        {canWrite && (
          <Button type="button" onClick={() => setInviting(true)} data-testid="affiliate-open-invite">
            <UserPlus className="mr-1.5 h-4 w-4" aria-hidden />
            {L.inviteByEmail}
          </Button>
        )}
      </div>

      {!rows ? (
        <SkeletonRows rows={4} />
      ) : rows.length === 0 && !hasListFilter(query) ? (
        <EmptyState testId="affiliate-partners" title={L.empty} />
      ) : (
        <Card padding="none">
          <div className="relative overflow-x-auto" onFocus={revealFocused}>
            <table className="w-full text-sm" data-testid="affiliate-partner-list">
              <thead className="text-left text-xs font-medium text-gray-500">
                <tr className="border-b border-gray-100 dark:border-gray-800">
                  <SortHeader label={T.partner} sortKey="name" query={query} set={set} firstDir="asc" />
                  <SortHeader label={L.contactEmail} sortKey="email" query={query} set={set} firstDir="asc" />
                  <SortHeader label={L.status} sortKey="status" query={query} set={set} firstDir="asc">
                    <ColumnFilter
                      label={L.status}
                      allLabel={T.all}
                      value={query.status}
                      options={PARTNER_LIST.statuses.map((s) => ({ value: s, label: L[`status${s}`] }))}
                      onChange={(v) => set({ status: v })}
                      testId="affiliate-col-filter-status"
                    />
                  </SortHeader>
                  <th className="whitespace-nowrap px-3 py-2">
                    <span className="inline-flex items-center gap-1">
                      {L.account}
                      <ColumnFilter
                        label={L.account}
                        allLabel={T.all}
                        value={query.account}
                        options={[
                          { value: 'linked', label: L.hasAccount },
                          { value: 'invited', label: T.accountInvited },
                          { value: 'none', label: T.accountNone },
                        ]}
                        onChange={(v) => set({ account: v })}
                        testId="affiliate-col-filter-account"
                      />
                    </span>
                  </th>
                  <SortHeader label={L.customers} sortKey="customers" query={query} set={set} numeric />
                  <SortHeader label={L.pending} sortKey="pending" query={query} set={set} numeric />
                  <SortHeader label={L.approved} sortKey="approved" query={query} set={set} numeric />
                  <SortHeader label={L.paid} sortKey="paid" query={query} set={set} numeric />
                  <th className="whitespace-nowrap px-3 py-2">
                    <span className="inline-flex items-center gap-1">
                      {L.payout}
                      <ColumnFilter
                        label={L.payout}
                        allLabel={T.all}
                        value={query.payout}
                        options={[
                          { value: 'set', label: T.payoutSet },
                          { value: 'none', label: L.payoutNone },
                        ]}
                        onChange={(v) => set({ payout: v })}
                        testId="affiliate-col-filter-payout"
                      />
                    </span>
                  </th>
                  <SortHeader label={T.created} sortKey="created" query={query} set={set} />
                  {/* Pinned to the right edge: a row's actions stay in reach while the columns scroll (#4020). */}
                  <th className="sticky right-0 bg-white px-3 py-2 text-right dark:bg-gray-900">
                    <span className="sr-only">{T.actions}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={11} className="px-4 py-6 text-center text-gray-500" data-testid="affiliate-partners-no-match">
                      {A.noMatch}
                    </td>
                  </tr>
                )}
                {rows.map((p) => (
                  <PartnerRow
                    key={p.id}
                    p={p}
                    L={L}
                    T={T}
                    locale={locale}
                    money={money}
                    canWrite={canWrite}
                    busy={busy}
                    revealed={revealed[p.id] ?? null}
                    inviteLink={inviteLinks[p.id] ?? null}
                    onInvite={() => void invite(p.id)}
                    onReveal={() => void reveal(p.id)}
                    onSetState={(status) => void setState(p.id, status)}
                    onTerminate={() => setTerminating({ id: p.id, date: '' })}
                    onTerms={() => setTermsFor({ id: p.id, name: p.displayName })}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {terminating && terminatingRow && (
        <ConfirmDialog
          open
          title={interpolate(T.terminateTitle, { partner: terminatingRow.displayName })}
          variant="danger"
          message={
            <div className="space-y-3">
              <p>{L.terminateFinal}</p>
              <Input
                type="date"
                label={L.terminateDate}
                value={terminating.date}
                onChange={(e) => setTerminating({ id: terminating.id, date: e.target.value })}
                data-testid="affiliate-terminate-date"
              />
            </div>
          }
          confirmLabel={L.confirmTerminate}
          cancelLabel={L.cancel}
          loading={busy}
          confirmDisabled={!terminating.date}
          onConfirm={() => void setState(terminating.id, 'TERMINATED', terminating.date)}
          onCancel={() => setTerminating(null)}
        />
      )}

      {termsFor && <PartnerTermsDialog partnerId={termsFor.id} partnerName={termsFor.name} canWrite={canWrite} onClose={() => setTermsFor(null)} />}

      {canWrite && inviting && (
        <InviteDialog title={L.inviteByEmail} closeLabel={L.cancel} onClose={() => setInviting(false)}>
          <div data-testid="affiliate-email-invite" className="space-y-3">
            <p className="text-sm text-gray-600 dark:text-gray-400">{L.inviteByEmailHint}</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label={L.contactEmail}
                type="email"
                required
                value={emailInvite.email}
                error={emailIssues.has('email') ? L.invalid : undefined}
                onChange={(e) => setEmailInvite({ ...emailInvite, email: e.target.value })}
                data-testid="affiliate-invite-email"
              />
              <Input
                label={L.displayNameOptional}
                hint={L.displayNameOptionalHint}
                value={emailInvite.displayName}
                error={emailIssues.has('displayName') ? L.invalid : undefined}
                onChange={(e) => setEmailInvite({ ...emailInvite, displayName: e.target.value })}
                data-testid="affiliate-invite-name"
              />
            </div>
            {emailInviteLink && (
              <div className="space-y-1">
                <p className="text-sm text-gray-600 dark:text-gray-400">{L.inviteLink}</p>
                <Input readOnly value={emailInviteLink} aria-label={L.inviteLink} data-testid="affiliate-email-invite-link" />
              </div>
            )}
            <Button type="button" disabled={busy || emailInvite.email.trim() === ''} onClick={() => void inviteByEmail()} data-testid="affiliate-email-invite-send">
              {L.invite}
            </Button>
          </div>

          <details className="mt-5 rounded-lg border border-gray-200 p-3 dark:border-gray-700" data-testid="affiliate-advanced">
            <summary className="cursor-pointer text-sm font-medium text-gray-700 dark:text-gray-300">{L.advanced}</summary>
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">{L.advancedHint}</p>
            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Input label={L.code} hint={L.codeHint} value={form.code} error={issues.has('code') ? L.invalid : undefined} onChange={(e) => setForm({ ...form, code: e.target.value })} data-testid="affiliate-new-code" />
              <Input label={L.displayName} value={form.displayName} error={issues.has('displayName') ? L.invalid : undefined} onChange={(e) => setForm({ ...form, displayName: e.target.value })} data-testid="affiliate-new-name" />
              <Input label={L.contactEmail} hint={L.contactEmailHint} type="email" value={form.contactEmail} error={issues.has('contactEmail') ? L.invalid : undefined} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} data-testid="affiliate-new-email" />
            </div>
            <div className="mt-3">
              <Button type="button" disabled={busy} onClick={() => void add()} data-testid="affiliate-add-partner">
                {L.add}
              </Button>
            </div>
          </details>
        </InviteDialog>
      )}
    </div>
  );
}

type PartnerTexts = ReturnType<typeof useT>['affiliatePartners'];

/** One partner, one row: what it is on the left, what can be done with it on the right. */
function PartnerRow({
  p,
  L,
  T,
  locale,
  money,
  canWrite,
  busy,
  revealed,
  inviteLink,
  onInvite,
  onReveal,
  onSetState,
  onTerminate,
  onTerms,
}: {
  p: Row;
  L: PartnerTexts;
  T: PartnerTexts['table'];
  locale: ReturnType<typeof useLocale>;
  money: (minor: number) => string;
  canWrite: boolean;
  busy: boolean;
  revealed: { iban: string; holder: string } | null;
  inviteLink: string | null;
  onInvite: () => void;
  onReveal: () => void;
  onSetState: (status: Status) => void;
  onTerminate: () => void;
  onTerms: () => void;
}) {
  const canInvite = canWrite && p.status === 'ACTIVE' && !p.hasAccount && !!p.contactEmail;
  const menu: { key: string; label: string; danger?: boolean; onClick: () => void }[] = [];
  if (canWrite && p.status === 'ACTIVE') menu.push({ key: 'suspend', label: L.suspend, onClick: () => onSetState('SUSPENDED') });
  if (canWrite && p.status === 'SUSPENDED') menu.push({ key: 'reactivate', label: L.reactivate, onClick: () => onSetState('ACTIVE') });
  if (canWrite && p.payoutIban && !revealed) menu.push({ key: 'reveal', label: L.reveal, onClick: onReveal });
  menu.push({ key: 'terms', label: L.termsMenu, onClick: onTerms });
  if (canWrite && p.status !== 'TERMINATED') menu.push({ key: 'terminate', label: L.terminate, danger: true, onClick: onTerminate });
  return (
    <>
      <tr className="border-t border-gray-100 align-top dark:border-gray-800" data-testid={`affiliate-partner-${p.code}`}>
        <td className="px-3 py-2">
          <div className="font-medium text-gray-900 dark:text-gray-100">{p.displayName}</div>
          <div className="max-w-[12rem] break-all font-mono text-[11px] leading-snug text-gray-500">{`?ref=${p.code}`}</div>
        </td>
        <td className="max-w-[14rem] break-words px-3 py-2 text-gray-700 dark:text-gray-300">{p.contactEmail ?? '—'}</td>
        <td className="px-3 py-2">
          <Badge variant={STATUS_VARIANT[p.status]}>{L[`status${p.status}`]}</Badge>
          {p.noticeEffectiveAt && (
            <div className="mt-1 text-xs text-gray-500">{interpolate(L.noticeFrom, { date: formatDate(p.noticeEffectiveAt, locale, { timeZone: 'UTC' }) })}</div>
          )}
        </td>
        <td className="px-3 py-2 text-gray-700 dark:text-gray-300" data-testid={`affiliate-account-${p.code}`}>
          {p.hasAccount ? (
            L.hasAccount
          ) : p.invitation ? (
            <span className="flex flex-col gap-0.5 text-xs text-gray-500 dark:text-gray-400" data-testid={`affiliate-invited-${p.code}`}>
              <span>
                {p.invitation.expired ? L.inviteExpired : L.invitedAt} · <RelativeTime date={p.invitation.sentAt} granularity="day" />
              </span>
            </span>
          ) : (
            L.noAccount
          )}
        </td>
        <td className="px-3 py-2 text-right tabular-nums">{p.customers}</td>
        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(p.totals.PENDING)}</td>
        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(p.totals.APPROVED)}</td>
        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(p.totals.PAID)}</td>
        <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
          {revealed ? (
            <span className="font-mono text-xs" data-testid={`affiliate-iban-${p.code}`}>
              {revealed.iban} · {revealed.holder}
            </span>
          ) : (
            <span className={p.payoutIban ? 'font-mono text-xs' : 'text-gray-500'}>{p.payoutIban ?? L.payoutNone}</span>
          )}
        </td>
        <td className="whitespace-nowrap px-3 py-2 text-gray-500">{formatDate(p.createdAt, locale)}</td>
        <td className="sticky right-0 bg-white px-3 py-2 shadow-[-6px_0_6px_-6px_rgba(0,0,0,0.12)] dark:bg-gray-900">
          <div className="flex items-center justify-end gap-1">
            {canInvite && (
              <Button
                type="button"
                size="sm"
                variant={p.invitation ? 'ghost' : 'primary'}
                className="whitespace-nowrap"
                disabled={busy}
                title={L.inviteHint}
                onClick={onInvite}
                data-testid={p.invitation ? `affiliate-reinvite-${p.code}` : `affiliate-invite-${p.code}`}
              >
                {p.invitation ? L.reinvite : L.invite}
              </Button>
            )}
            {menu.length > 0 && <RowMenu label={interpolate(T.moreFor, { partner: p.displayName })} items={menu} testId={`affiliate-row-menu-${p.code}`} disabled={busy} />}
          </div>
        </td>
      </tr>
      {inviteLink && (
        <tr>
          <td colSpan={11} className="px-4 pb-3">
            <p className="text-sm text-gray-600 dark:text-gray-400">{L.inviteLink}</p>
            <Input readOnly value={inviteLink} aria-label={L.inviteLink} data-testid={`affiliate-invite-link-${p.code}`} />
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * A small menu anchored to its button, placed on the viewport (`position:
 * fixed`) and rendered into <body> (#4031): inside the table it sat in a row's
 * sticky actions cell, and the next row's sticky cell painted over it. Escape, a
 * click outside both the button and the menu, or a scroll closes it.
 *
 * Kept inside the viewport (#4041): the right-most header's menu used to open
 * at the button's left edge and run past the window, and reaching it meant a
 * scroll — which closed it. The menu is measured before paint and shifted (or
 * flipped above its button) to fit; a scroll inside the menu itself never
 * closes it.
 */
function usePopover(align: 'left' | 'right') {
  const anchor = useRef<HTMLSpanElement>(null);
  const menu = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ top: number; left?: number; right?: number } | null>(null);
  const close = useCallback(() => setPos(null), []);
  const toggle = useCallback(() => {
    setPos((was) => {
      if (was) return null;
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return null;
      return align === 'left' ? { top: r.bottom + 4, left: r.left } : { top: r.bottom + 4, right: window.innerWidth - r.right };
    });
  }, [align]);
  useLayoutEffect(() => {
    const el = menu.current;
    const a = anchor.current?.getBoundingClientRect();
    if (!pos || !el || !a) return;
    const m = el.getBoundingClientRect();
    const margin = 8;
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    if (m.right > vw - margin || m.left < margin) {
      const left = Math.max(margin, Math.min(m.left, vw - margin - m.width));
      el.style.left = `${left}px`;
      el.style.right = 'auto';
    }
    if (m.bottom > vh - margin && a.top - 4 - m.height >= margin) {
      el.style.top = `${a.top - 4 - m.height}px`;
    }
  }, [pos]);
  useEffect(() => {
    if (!pos) return;
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && menu.current?.contains(e.target)) return;
      close();
    };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (anchor.current?.contains(target) || menu.current?.contains(target)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [pos, close]);
  return { anchor, menu, pos, toggle, close };
}

const MENU_CLASS = 'fixed z-50 flex flex-col rounded-lg border border-gray-200 bg-white p-1 text-sm font-normal shadow-lg dark:border-gray-700 dark:bg-gray-900';

/** A column's filter: a small button in the header that opens its choices. */
function ColumnFilter({
  label,
  allLabel,
  value,
  options,
  onChange,
  testId,
}: {
  label: string;
  allLabel: string;
  value: string | null;
  options: { value: string; label: string }[];
  onChange: (value: string | null) => void;
  testId: string;
}) {
  const { anchor, menu, pos, toggle, close } = usePopover('left');
  return (
    <span ref={anchor} className="relative ml-1 inline-flex align-middle">
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={pos !== null}
        aria-label={label}
        onClick={toggle}
        className={`rounded p-1 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-gray-800 ${value ? 'text-blue-600 dark:text-blue-400' : ''}`}
        data-testid={testId}
        data-active={value ? 'true' : undefined}
      >
        <Filter className="h-3.5 w-3.5" aria-hidden />
      </button>
      {pos && createPortal(
        <span ref={menu} role="group" aria-label={label} style={{ top: pos.top, left: pos.left }} className={`${MENU_CLASS} min-w-[10rem]`}>
          {[{ value: '', label: allLabel }, ...options].map((o) => (
            <button
              key={o.value || 'all'}
              type="button"
              aria-pressed={(value ?? '') === o.value}
              onClick={() => {
                onChange(o.value || null);
                close();
              }}
              className={`rounded px-2 py-1 text-left text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-800 ${(value ?? '') === o.value ? 'font-semibold' : ''}`}
              data-testid={`${testId}-${o.value || 'all'}`}
            >
              {o.label}
            </button>
          ))}
        </span>,
        document.body,
      )}
    </span>
  );
}

/** The row's rarer actions behind "…". */
function RowMenu({ label, items, testId, disabled }: { label: string; items: { key: string; label: string; danger?: boolean; onClick: () => void }[]; testId: string; disabled: boolean }) {
  const { anchor, menu, pos, toggle, close } = usePopover('right');
  return (
    <span ref={anchor} className="relative inline-flex">
      <Button type="button" size="sm" variant="ghost" aria-label={label} aria-haspopup="true" aria-expanded={pos !== null} disabled={disabled} onClick={toggle} data-testid={testId}>
        <MoreHorizontal className="h-4 w-4" aria-hidden />
      </Button>
      {pos && createPortal(
        <span ref={menu} role="group" aria-label={label} style={{ top: pos.top, right: pos.right }} className={`${MENU_CLASS} min-w-[11rem]`}>
          {items.map((i) => (
            <button
              key={i.key}
              type="button"
              onClick={() => {
                close();
                i.onClick();
              }}
              className={`rounded px-2 py-1.5 text-left hover:bg-gray-100 dark:hover:bg-gray-800 ${i.danger ? 'text-red-600 dark:text-red-400' : 'text-gray-700 dark:text-gray-200'}`}
              data-testid={`${testId}-${i.key}`}
            >
              {i.label}
            </button>
          ))}
        </span>,
        document.body,
      )}
    </span>
  );
}

/** The invite dialog: the toolbar's "Invite a partner" (#4016). */
function InviteDialog({ title, closeLabel, onClose, children }: { title: string; closeLabel: string; onClose: () => void; children: ReactNode }) {
  const ref = useModalFocus<HTMLDivElement>(true, onClose);
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="affiliate-invite-title"
        tabIndex={-1}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-5 shadow-xl dark:bg-gray-800"
        onClick={(e) => e.stopPropagation()}
        data-testid="affiliate-invite-dialog"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 id="affiliate-invite-title" className="text-base font-semibold text-gray-900 dark:text-gray-100">
            {title}
          </h2>
          <Button type="button" size="sm" variant="ghost" onClick={onClose} data-testid="affiliate-invite-close">
            {closeLabel}
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}
