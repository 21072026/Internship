'use client';

import { useRangePick, withRows } from '@/lib/rangePick';
import { STICKY_BAR } from '@/components/ui/stickyBar';
import { useLastPage } from '@/lib/useLastPage';
import { ListPager } from '@/components/ui/ListPager';
import { NoMatches } from '@/components/ui/NoMatches';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { signIn, useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge, RoleBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useAskText, useConfirm } from '@/components/ui/ConfirmProvider';
import { interpolate } from '@/lib/interpolate';
import { MoreMenu } from '@/components/ui/MoreMenu';
import { roleHome } from '@/lib/roleHome';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { UserEraseForm } from '@/components/UserEraseForm';
import { RoleConvertButton } from '@/components/RoleConvertButton';
import { AdminRolesPanel } from '@/components/admin/AdminRolesPanel';
import { useT } from '@/i18n/client';
import { accountStateWord, type AccountState } from '@/lib/accountState';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { ListSortSelect } from '@/components/ListSortSelect';
import { parseListSort } from '@/lib/listSort';
import { SavedViews } from '@/components/SavedViews';
import { ExportCsvLink } from '@/components/admin/ExportCsvLink';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { useVertical } from '@/lib/verticalClient';
import { verticalCapabilities, verticalHasCapability } from '@/lib/verticals';
import { hasSalesSurface } from '@/lib/salesSurface';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { adminFailure } from '@/lib/adminFailure';
import { ShownError, shownMessage } from '@/lib/apiFailure';
import { useListState, useListScroll } from '@/lib/useListState';
import { knownValue } from '@/lib/listUrlState';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';
import { useToast } from '@/components/ui/Toast';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { sendRequest } from '@/lib/sendRequest';
import { May, useWholeOrg } from '@/lib/adminTierClient';
import { BenchDialog, type BenchDetails } from '@/components/admin/BenchDialog';
import { HandoverLink, LeftoversList, WaitingLinks, useDeactivateQuestion } from '@/components/admin/MentorHandover';

interface AdminUser {
  id: string;
  fullName: string;
  email: string;
  role: 'ADMIN' | 'MENTOR' | 'MENTEE' | 'COMPANY' | 'SOURCE' | 'AFFILIATE';
  isActive: boolean;
  emailVerified: boolean;
  accountState?: AccountState;
  // Break-glass exemption from enforced SSO (#1950). Only admins can hold one.
  ssoExempt?: boolean;
  // The sales dispatcher (#3656): sees and works the whole sales book.
  salesDispatcher?: boolean;
  // False when colleagues may not hand this person leads (#3979).
  acceptsLeadHandoffs?: boolean;
  // Does this account have an authenticator enrolled (#1543)? The reset action
  // is only offered where there is a factor to clear.
  twoFactorEnabled?: boolean;
  // On the bench (#1778): ACTIVE | BENCHED.
  participantState?: string;
  benchedReason?: string | null;
  // Who switched the account off, a colleague or a people-list feed, by name.
  closedBy?: string | null;
  // Active mentees (leads) this person still looks after.
  activeMentees?: number;
  quietMentees?: number;
  lateMentees?: number;
}

// Which badge each account state gets. `warning` (amber) is for "waiting on
// someone", `danger` (red) for "this person cannot be reached at all" — the
// distinction the old single "Inactive" badge hid (#1194).
const STATE_BADGE: Record<AccountState, 'success' | 'warning' | 'danger' | 'default'> = {
  active: 'success',
  unverified: 'warning',
  pending_approval: 'warning',
  deactivated: 'warning',
  // Expected for a lead or an imported record, not a fault.
  no_login: 'default',
  placeholder_email: 'danger',
  erased: 'danger',
};

type RoleLabel = 'admin' | 'mentor' | 'mentee' | 'company' | 'source' | 'affiliate';

const ROLE_FILTERS = ['ALL', 'ADMIN', 'MENTOR', 'MENTEE', 'COMPANY', 'SOURCE', 'AFFILIATE'] as const;
/** Where a search that missed in the open view does match. */
type Elsewhere = { active: number; waiting: number; archived: number };

const STATUS_VIEWS = ['ACTIVE', 'WAITING', 'BENCHED', 'ARCHIVED'] as const;

export default function AdminUsersPage() {
  const t = useT();
  const toast = useToast();
  const write = useAdminWrite();
  const mayDeactivate = useDeactivateQuestion();
  const vertical = useVertical();
  const router = useRouter();
  const askText = useAskText();
  const confirm = useConfirm();
  const { data: session } = useSession();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  // In the address (docs/lists.md), so Back returns to the same rows.
  const { values, set, page, setPage } = useListState({ role: 'ALL', view: 'ACTIVE', search: '', sort: 'newest', page: '1' });
  const { search } = values;
  const sort = parseListSort(values.sort);
  const filter = knownValue(values.role, ROLE_FILTERS, 'ALL');
  // A referring source signs in only in the internship product, a partner only in the sales one.
  const foreignRole = verticalHasCapability(vertical, 'affiliate') ? 'SOURCE' : 'AFFILIATE';
  const roleFilters = ROLE_FILTERS.filter((r) => r !== foreignRole || r === filter);
  // Archived = deactivated (isActive=false). Default view hides them so the list
  // stays uncluttered; the "Archived" tab reveals them for reactivation (#570).
  const statusView = knownValue(values.view, STATUS_VIEWS, 'ACTIVE');
  // The bulk bench (#1778): the rows ticked on this page.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [benchNote, setBenchNote] = useState('');
  const [benching, setBenching] = useState<{ ids: string[]; who: string; mentee: boolean } | null>(null);
  const [debouncedSearch, setDebouncedSearch] = useState(search.trim());
  const [total, setTotal] = useState(0);
  const [archivedCount, setArchivedCount] = useState(0);
  const [elsewhere, setElsewhere] = useState<Elsewhere | null>(null);
  const [waitingCount, setWaitingCount] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [resendResult, setResendResult] = useState<{ userId: string; ok: boolean; message?: string } | null>(null);
  const [impersonateError, setImpersonateError] = useState<{ userId: string; message: string } | null>(null);
  const [actionError, setActionError] = useState<{ userId: string; message: string } | null>(null);
  // Row whose erasure panel is open. Deleting an account is an admin action
  // that belongs here, not inside an impersonated session — /api/account
  // refuses credential changes and deletion while impersonating, and no admin
  // knows the account holder's password anyway.
  const [eraseId, setEraseId] = useState<string | null>(null);
  // Accounts currently locked out by brute-force protection (#1541). Kept in
  // its own map rather than folded into the user rows: it comes from its own
  // endpoint, and the directory query stays untouched.
  const [lockedIds, setLockedIds] = useState<Set<string>>(new Set());
  const PAGE_SIZE = 20;

  const loginAs = async (u: AdminUser) => {
    if (busyId) return; // guard against a double-click firing two grants at once
    // Cancel means cancel (#4208); an empty reason is still allowed.
    const reason = await askText({ label: t.usersAdmin.impersonateReason, confirmLabel: t.usersAdmin.loginAs, maxLength: 300 });
    if (reason === null) return;
    setBusyId(u.id);
    setImpersonateError(null);
    try {
      const res = await fetch('/api/admin/impersonate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId: u.id, reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new ShownError(adminFailure(res, data, t, { fallback: t.usersAdmin.impersonateFailed }));
      const signed = await signIn('impersonate', { grant: data.grant, redirect: false });
      if (signed?.ok) {
        router.push(roleHome(u.role));
        router.refresh();
        return;
      }
      throw new Error(t.usersAdmin.impersonateFailed);
    } catch (err) {
      setImpersonateError({ userId: u.id, message: shownMessage(err, t.usersAdmin.impersonateFailed) });
    }
    setBusyId(null);
  };

  // Server-side pagination (#855): this screen used to pull every user in the
  // tenant — email, phone, university, the lot — and slice it in the browser.
  // It now asks for one page of the `directory` field set, so a single request
  // can no longer walk off with the whole PII table.
  const wholeOrg = useWholeOrg();
  const beginRequest = useLatestRequest();
  // What the filters ask for, without the page: the CSV file asks the same.
  const listQuery = new URLSearchParams({
    view: 'directory',
    sort,
    status: statusView === 'ACTIVE' ? 'active' : statusView === 'WAITING' ? 'waiting' : statusView === 'BENCHED' ? 'benched' : 'archived',
    ...(filter !== 'ALL' ? { role: filter } : {}),
    ...(debouncedSearch ? { search: debouncedSearch } : {}),
  }).toString();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    const got = await loadJson<{ users?: AdminUser[]; total?: number; archivedCount?: number; waitingCount?: number; elsewhere?: Elsewhere }>(`/api/users?${listQuery}&page=${page}&perPage=${PAGE_SIZE}`);
    if (!isLatest()) return;
    setFailed(got.state !== 'ok');
    if (got.state !== 'ok') { setLoading(false); return; }
    const data = got.data;
    setUsers(data.users ?? []);
    setTotal(data.total ?? 0);
    setArchivedCount(data.archivedCount ?? 0);
    setWaitingCount(data.waitingCount ?? 0);
    setElsewhere(data.elsewhere ?? null);
    // Best effort: a lockout list that fails to load must not blank the user
    // directory, it only means the "Locked" badges are missing this render.
    if (wholeOrg) try {
      const lockRes = await fetch('/api/admin/lockouts');
      const lockData = await lockRes.json();
      if (!isLatest()) return;
      setLockedIds(
        new Set(
          ((lockData.lockouts ?? []) as { userId: string | null }[])
            .map((l) => l.userId)
            .filter((v): v is string => !!v),
        ),
      );
    } catch {
      if (!isLatest()) return;
      // ignored on purpose — see above
    }
    setLoading(false);
  }, [page, listQuery, beginRequest, wholeOrg]);

  useEffect(() => {
    load();
  }, [load]);

  // Debounce the search box so typing doesn't fire a query per keystroke.
  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(id);
  }, [search]);

  // Bench or return people (#1778) — one person or the ticked rows. Never a
  // deactivation: the server keeps isActive, sessions and consent as they are.
  const bench = async (ids: string[], benched: boolean, details: BenchDetails = {}) => {
    if (ids.length === 0) return false;
    setBusyId(ids.length === 1 ? ids[0] : 'bulk');
    try {
      const res =
        ids.length === 1
          ? await write(`/api/admin/users/${ids[0]}/bench`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ benched, ...details }) })
          : await write('/api/admin/users/bench', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userIds: ids, benched, ...details }) });
      if (res.ok) {
        // Somebody already in that state, or no longer there, is left out: say how many changed.
        const data = await res.json().catch(() => ({}));
        setBenchNote(
          [
            ids.length > 1 ? interpolate(t.bench.changed, { done: String(data.changed ?? 0), total: String(ids.length) }) : '',
            // A date needs the person's own yes to being written to again.
            data.noConsent ? interpolate(t.bench.noConsent, { n: String(data.noConsent) }) : '',
          ].filter(Boolean).join(' '),
        );
        setSelected(new Set());
        await load();
      }
      return res.ok;
    } finally {
      setBusyId(null);
    }
  };
  const reinviteBench = async () => {
    if (!(await confirm({ message: t.bench.reinviteConfirm, confirmLabel: t.bench.reinvite }))) return;
    setBusyId('reinvite');
    try {
      const res = await sendRequest('/api/admin/users/bench/reinvite', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok) toast(t.bench.reinvited.replace('{n}', String(data.reminded ?? 0)));
      else toast(adminFailure(res, data, t, { fallback: t.bench.failed }), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const toggleActive = async (u: AdminUser) => {
    if (u.isActive && !(await mayDeactivate(u))) return;
    setBusyId(u.id);
    try {
      const res = await write(`/api/users/${u.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      if (!res.ok) return;
      // Reload rather than patching in place: the active/archived split is a
      // server-side filter now, so the row belongs on the other tab.
      await load();
      // The row has just left the screen: say where it went, and offer the way back.
      const note = (u.isActive ? t.usersAdmin.deactivatedNote : t.usersAdmin.activatedNote).replace('{name}', u.fullName);
      toast(note, 'success', u.isActive ? { label: t.usersAdmin.undo, onClick: () => void latestToggle.current({ ...u, isActive: false }) } : undefined);
    } finally {
      setBusyId(null);
    }
  };
  // "Undo" is pressed later, maybe on another tab of the list: it must reload that one.
  const latestToggle = useRef(toggleActive);
  useEffect(() => { latestToggle.current = toggleActive; });

  // Push a fresh verification link to someone who never clicked the first one.
  // The self-service resend on the sign-in page only helps a user who comes
  // back and tries again — someone who never received the mail has no reason
  // to, so without this the account is stuck for good (#1194).
  const resendVerification = async (u: AdminUser) => {
    setBusyId(u.id);
    setResendResult(null);
    try {
      const res = await fetch(`/api/users/${u.id}/resend-verification`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      setResendResult(
        res.ok && data.emailSent !== false
          ? { userId: u.id, ok: true }
          : { userId: u.id, ok: false, message: res.ok ? t.adminErrors.mail_failed : adminFailure(res, data, t) },
      );
    } catch (e) {
      setResendResult({ userId: u.id, ok: false, message: shownMessage(e, t.common.error) });
    } finally {
      setBusyId(null);
    }
  };

  // Force the target out of the product now: every existing session dies on its
  // next request and every remembered device is forgotten. Deliberately harsher
  // than a password reset (which revokes nothing) and gentler than deactivation
  // (which the person cannot come back from).
  const forceSignOut = async (u: AdminUser) => {
    if (busyId) return;
    if (!(await confirm({ message: t.usersAdmin.forceSignOutConfirm.replace('{name}', u.fullName), confirmLabel: t.usersAdmin.forceSignOut, danger: true }))) return;
    setBusyId(u.id);
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/users/${u.id}/sign-out-all`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new ShownError(adminFailure(res, data, t, { fallback: t.usersAdmin.forceSignOutFailed }));
      toast(t.usersAdmin.forceSignOutDone.replace('{name}', u.fullName));
    } catch (e) {
      setActionError({ userId: u.id, message: shownMessage(e, t.common.error) });
    } finally {
      setBusyId(null);
    }
  };

  // One switch on the person's account: post it, then show the list as it is now.
  const postSwitch = async (u: AdminUser, path: 'sales-dispatcher' | 'lead-handoffs' | 'sso-exempt', body: Record<string, boolean>) => {
    setBusyId(u.id);
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/users/${u.id}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new ShownError(adminFailure(res, data, t));
      await load();
    } catch (e) {
      setActionError({ userId: u.id, message: shownMessage(e, t.common.error) });
    } finally {
      setBusyId(null);
    }
  };

  // The sales dispatcher (#3656, POST /api/admin/users/[id]/sales-dispatcher):
  // offered on active sales reps of a vertical with the sales board only.
  const salesBoard = hasSalesSurface('MENTOR', verticalCapabilities(vertical));
  const toggleSalesDispatcher = async (u: AdminUser) => {
    if (busyId) return;
    const next = !u.salesDispatcher;
    const question = (next ? t.usersAdmin.salesDispatcherGrantConfirm : t.usersAdmin.salesDispatcherRevokeConfirm).replace('{name}', u.fullName);
    if (!(await confirm({ message: question, confirmLabel: next ? t.usersAdmin.salesDispatcherGrant : t.usersAdmin.salesDispatcherRevoke }))) return;
    await postSwitch(u, 'sales-dispatcher', { enabled: next });
  };

  // Lead hand-offs to this person on or off (#3979, POST /api/admin/users/[id]/lead-handoffs).
  const toggleLeadHandoffs = async (u: AdminUser) => {
    if (busyId) return;
    const next = u.acceptsLeadHandoffs === false;
    const question = (next ? t.usersAdmin.leadHandoffsOpenConfirm : t.usersAdmin.leadHandoffsCloseConfirm).replace(/\{name\}/g, u.fullName);
    if (!(await confirm({ message: question, confirmLabel: next ? t.usersAdmin.leadHandoffsOpen : t.usersAdmin.leadHandoffsClose }))) return;
    await postSwitch(u, 'lead-handoffs', { enabled: next });
  };

  // Grant or revoke the break-glass exemption from enforced SSO (#1950). The
  // confirmation is not ceremony: an exemption is a password door into a tenant
  // that has told its auditors it has none, and revoking the last one while
  // enforcement is on is refused server-side for the opposite reason.
  const toggleSsoExempt = async (u: AdminUser) => {
    if (busyId) return;
    const next = !u.ssoExempt;
    const question = next
      ? t.usersAdmin.ssoExemptGrantConfirm.replace('{name}', u.fullName)
      : t.usersAdmin.ssoExemptRevokeConfirm.replace('{name}', u.fullName);
    if (!(await confirm({ message: question, confirmLabel: next ? t.usersAdmin.ssoExemptGrant : t.usersAdmin.ssoExemptRevoke }))) return;
    await postSwitch(u, 'sso-exempt', { exempt: next });
  };

  // Last resort for "I lost my phone and never saved the recovery codes"
  // (#1543). The confirmation is not ceremony: this removes a protection from
  // somebody else's account, so the admin is told in the prompt exactly what
  // happens — the factor and its recovery codes go, every session and
  // remembered device dies, and the owner is notified naming them. The button
  // is hidden for admin targets and for rows with no factor, but the endpoint
  // is the control: it refuses both regardless of what the UI offers.
  const resetTwoFactor = async (u: AdminUser) => {
    if (busyId) return;
    if (!(await confirm({ message: t.usersAdmin.reset2faConfirm.replace('{name}', u.fullName), confirmLabel: t.usersAdmin.reset2fa, danger: true }))) return;
    setBusyId(u.id);
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/users/${u.id}/reset-2fa`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new ShownError(adminFailure(res, data, t, { fallback: t.usersAdmin.reset2faFailed }));
      await load();
    } catch (e) {
      setActionError({ userId: u.id, message: shownMessage(e, t.common.error) });
    } finally {
      setBusyId(null);
    }
  };

  // Clear a brute-force lockout for someone who locked themselves out.
  const unlock = async (u: AdminUser) => {
    if (busyId) return;
    setBusyId(u.id);
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/users/${u.id}/lockout`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new ShownError(adminFailure(res, data, t, { fallback: t.usersAdmin.unlockFailed }));
      await load();
    } catch (e) {
      setActionError({ userId: u.id, message: shownMessage(e, t.common.error) });
    } finally {
      setBusyId(null);
    }
  };

  const stateLabel = (state: AccountState): string => accountStateWord(state, t.usersAdmin);

  // The one-line "so what do I do about it?" under the badge. Only the states
  // that need an explanation carry one.
  const stateHint = (state: AccountState): string | null =>
    ({
      unverified: t.usersAdmin.stateUnverifiedHint,
      pending_approval: t.usersAdmin.statePendingApprovalHint,
      no_login: t.usersAdmin.stateNoLoginHint,
      placeholder_email: t.usersAdmin.statePlaceholderEmailHint,
    })[state as 'unverified' | 'pending_approval' | 'no_login' | 'placeholder_email'] ?? null;

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  useLastPage(loading || failed ? null : users, total, PAGE_SIZE, page, setPage);
  const shown = users;
  // Who can be set aside; the others have no box.
  const pickable = (u: AdminUser) => u.isActive && ['ADMIN', 'MENTOR', 'MENTEE'].includes(u.role);
  const pick = useRangePick(shown.filter(pickable).map((u) => u.id), (rows, on) => setSelected(new Set(withRows([...selected], rows, on))));

  useListScroll(!loading);

  // WCAG 4.1.3 (#2864): the list is rewritten in place without moving focus,
  // so the new result count is spoken (debounced) while a filter is active.
  useFilterAnnouncement(!loading && (debouncedSearch !== '' || filter !== 'ALL' || statusView !== 'ACTIVE') ? resultCountMessage(t.a11y, total) : null);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.usersAdmin.title}</h1>
          <p className="text-gray-500 mt-1">{t.usersAdmin.subtitle}</p>
        </div>
        <ExportCsvLink dataset="users" qs={listQuery} />
      </div>

      <div className="inline-flex items-center gap-1 mb-4 p-1 rounded-lg bg-gray-100 dark:bg-gray-800">
        {STATUS_VIEWS.filter((s) => s !== 'WAITING' || waitingCount > 0 || statusView === 'WAITING').map((s) => (
          <button
            key={s}
            data-testid={`status-view-${s.toLowerCase()}`}
            onClick={() => set({ view: s })}
            className={`min-h-11 px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
              statusView === s ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 shadow-sm' : 'text-gray-600 hover:text-gray-700 dark:hover:text-gray-300'
            }`}
          >
            {s === 'ACTIVE' ? t.usersAdmin.viewActive : s === 'WAITING' ? `${t.usersAdmin.viewWaiting} (${waitingCount})` : s === 'BENCHED' ? t.bench.view : `${t.usersAdmin.viewArchived}${archivedCount ? ` (${archivedCount})` : ''}`}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        {roleFilters.map((r) => (
          <button
            key={r}
            onClick={() => set({ role: r })}
            className={`min-h-11 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              filter === r ? 'bg-blue-600 text-white' : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
            }`}
          >
            {r === 'ALL' ? t.common.all : t.roleNames[r.toLowerCase() as RoleLabel]}
          </button>
        ))}
        <input
          type="search"
          data-testid="users-search"
          value={search}
          onChange={(e) => set({ search: e.target.value })}
          aria-label={t.usersAdmin.searchPlaceholder}
          placeholder={t.usersAdmin.searchPlaceholder}
          className="ml-auto min-h-11 w-full sm:w-64 rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
        />
        <ListSortSelect value={sort} onChange={(v) => set({ sort: v })} testId="users-sort" />
      </div>
      <div className="mb-4">
        <SavedViews
          storageKey="users-views"
          surface="users"
          current={{ filter, statusView, search, sort }}
          onApply={(f) =>
            set({
              role: knownValue(f.filter, ROLE_FILTERS, 'ALL'),
              view: knownValue(f.statusView, STATUS_VIEWS, 'ACTIVE'),
              search: f.search || '',
              sort: parseListSort(f.sort),
            })
          }
        />
      </div>

      {(selected.size > 0 || statusView === 'BENCHED' || benchNote) && (
        <div className={`mb-4 flex flex-wrap items-center gap-2 ${selected.size > 0 ? STICKY_BAR : ''}`} data-testid="bench-bar">
          {selected.size > 0 && (
            <>
              <span className="text-sm text-gray-600 dark:text-gray-300">{t.bench.selected.replace('{n}', String(selected.size))}</span>
              <May permission="user.write"><Button size="sm" variant="outline" loading={busyId === 'bulk'} onClick={() => (statusView === 'BENCHED' ? void bench([...selected], false) : setBenching({ ids: [...selected], who: t.bench.selected.replace('{n}', String(selected.size)), mentee: true }))} data-testid="bench-bulk">
                {statusView === 'BENCHED' ? t.bench.returnSelected : t.bench.benchSelected}
              </Button></May>
            </>
          )}
          {statusView === 'BENCHED' && (
            <May permission="user.write"><Button size="sm" variant="outline" loading={busyId === 'reinvite'} onClick={reinviteBench} data-testid="bench-reinvite">
              {t.bench.reinvite}
            </Button></May>
          )}
          {benchNote && <span role="status" className="text-sm text-gray-600 dark:text-gray-300">{benchNote}</span>}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t.usersAdmin.title} ({total})</CardTitle>
        </CardHeader>
        {loading ? (
          <SkeletonRows rows={6} />
        ) : failed ? (
          <LoadErrorLine onRetry={() => void load()} />
        ) : shown.length === 0 ? (
          <NoMatches
            onClear={values.search || values.role !== 'ALL' ? () => set({ search: '', role: 'ALL' }) : undefined}
            elsewhere={elsewhere ? ([
              ['ACTIVE', t.usersAdmin.viewActive, elsewhere.active],
              ['WAITING', t.usersAdmin.viewWaiting, elsewhere.waiting],
              ['ARCHIVED', t.usersAdmin.viewArchived, elsewhere.archived],
            ] as const).map(([view, label, count]) => ({ key: view, label, count, onOpen: () => set({ view, role: 'ALL' }) })) : []}
          />
        ) : (
          <div className="divide-y divide-gray-50">
            {/* One sentence for the page: a lead list repeats this state on every row. */}
            {shown.some((u) => u.accountState === 'no_login') && (
              <p className="pb-3 text-xs text-gray-500 dark:text-gray-400" data-testid="no-login-legend">
                <span className="font-medium">{t.usersAdmin.stateNoLogin}:</span> {t.usersAdmin.stateNoLoginHint}
              </p>
            )}
            {shown.map((u) => (
              <div key={u.id} className="relative py-3">
              <div data-testid={`user-row-${u.id}`} className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                <div className="min-w-0 w-full sm:w-auto max-sm:pr-12 flex items-start gap-2">
                  {pickable(u) ? (
                    <May permission="user.write"><input
                      type="checkbox"
                      className="mt-1"
                      aria-label={t.bench.select.replace('{name}', u.fullName)}
                      checked={selected.has(u.id)}
                      onChange={pick(u.id)}
                      data-testid={`bench-select-${u.id}`}
                    /></May>
                  ) : statusView === 'ACTIVE' && (
                    // Same width as the box, so every name starts on one line.
                    <span aria-hidden="true" className="w-[13px] shrink-0 max-sm:hidden" />
                  )}
                <div className="min-w-0">
                  {u.role === 'MENTEE' ? (
                    <Link href={`/admin/candidates/${u.id}`} className="text-sm font-medium text-gray-900 hover:text-blue-600 truncate block underline decoration-dotted underline-offset-2 hover:decoration-solid">
                      {u.fullName}
                    </Link>
                  ) : (
                    <p className="text-sm font-medium text-gray-900 truncate">
                      <PersonHoverCard personId={u.id} name={u.fullName} role={u.role} />
                    </p>
                  )}
                  <p className="text-xs text-gray-500 truncate">{u.email}</p>
                  {/* Why this account is unreachable, and what to do about it.
                      One "Inactive" badge used to cover five situations (#1194). */}
                  {u.accountState && u.accountState !== 'no_login' && stateHint(u.accountState) && (
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{stateHint(u.accountState)}</p>
                  )}
                  {resendResult?.userId === u.id && (
                    <p className={`text-xs mt-1 ${resendResult.ok ? 'text-green-600 dark:text-green-400' : 'text-red-600'}`}>
                      {resendResult.ok
                        ? t.usersAdmin.resendSent
                        : t.usersAdmin.resendFailed.replace('{e}', resendResult.message ?? '')}
                    </p>
                  )}
                  {impersonateError?.userId === u.id && (
                    <p className="text-xs text-red-600 mt-1">{impersonateError.message}</p>
                  )}
                  {actionError?.userId === u.id && (
                    <p className="text-xs text-red-600 mt-1">{actionError.message}</p>
                  )}
                </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <RoleBadge role={u.role} />
                  <Badge variant={u.accountState ? STATE_BADGE[u.accountState] : u.isActive ? 'success' : 'warning'}>
                    {u.accountState
                      ? stateLabel(u.accountState)
                      : u.isActive
                        ? t.usersAdmin.active
                        : t.usersAdmin.inactive}
                  </Badge>
                  <HandoverLink person={u} />
                  {!u.isActive && u.closedBy && <span className="min-w-0 break-words text-sm text-gray-500" data-testid={`closed-by-${u.id}`}>{t.usersAdmin.closedBy}: {u.closedBy}</span>}
                  {!u.isActive && <LeftoversList userId={u.id} />}
                  <WaitingLinks person={u} />
                  {lockedIds.has(u.id) && (
                    <Badge variant="danger" data-testid={`locked-badge-${u.id}`}>{t.usersAdmin.locked}</Badge>
                  )}
                  {u.salesDispatcher && (
                    <Badge variant="info" data-testid={`sales-dispatcher-badge-${u.id}`}>{t.usersAdmin.salesDispatcherBadge}</Badge>
                  )}
                  {salesBoard && u.acceptsLeadHandoffs === false && (
                    <Badge variant="warning" data-testid={`lead-handoffs-closed-badge-${u.id}`}>{t.usersAdmin.leadHandoffsClosedBadge}</Badge>
                  )}
                  {u.participantState === 'BENCHED' && (
                    <Badge variant="warning" data-testid={`benched-badge-${u.id}`}>{t.bench.badge}</Badge>
                  )}
                  {u.participantState === 'BENCHED' && u.benchedReason && (
                    <span className="min-w-0 break-words text-sm text-gray-500" data-testid={`benched-reason-${u.id}`}>{u.benchedReason}</span>
                  )}
                  {/* Enforced SSO's break-glass holder (#1950). Badged in the
                      directory on purpose: an exemption nobody can see is how a
                      temporary back door becomes a permanent one. */}
                  {u.ssoExempt && (
                    <Badge variant="warning" data-testid={`sso-exempt-badge-${u.id}`}>{t.usersAdmin.ssoExempt}</Badge>
                  )}
                  {lockedIds.has(u.id) && u.role !== 'ADMIN' && (
                    <May permission="user.write"><Button
                      variant="outline"
                      size="sm"
                      loading={busyId === u.id}
                      disabled={!!busyId}
                      data-testid={`unlock-user-${u.id}`}
                      onClick={() => unlock(u)}
                    >
                      {t.usersAdmin.unlock}
                    </Button></May>
                  )}
                  {u.accountState === 'unverified' && (
                    <May permission="user.write"><Button
                      variant="outline"
                      size="sm"
                      loading={busyId === u.id}
                      disabled={!!busyId}
                      data-testid={`resend-verification-${u.id}`}
                      onClick={() => resendVerification(u)}
                    >
                      {t.usersAdmin.resendVerification}
                    </Button></May>
                  )}
                  {u.id !== session?.user?.id && u.accountState !== 'no_login' && (
                    <May permission="user.write"><Button variant="ghost" size="sm" loading={busyId === u.id} disabled={!!busyId} onClick={() => loginAs(u)}>
                      {t.usersAdmin.loginAs}
                    </Button></May>
                  )}
                  {!u.isActive && (
                    <May permission="user.write"><Button size="sm" loading={busyId === u.id} onClick={() => toggleActive(u)}>
                      {t.usersAdmin.activate}
                    </Button></May>
                  )}
                  <May permission="user.write"><MoreMenu label={t.usersAdmin.moreActions.replace('{name}', u.fullName)} testId={`user-actions-${u.id}`}>
                    {/* A record without a login is rarely the one to sign in as: kept, but not on every row. */}
                    {u.id !== session?.user?.id && u.accountState === 'no_login' && (
                      <Button variant="ghost" size="sm" loading={busyId === u.id} disabled={!!busyId} onClick={() => loginAs(u)}>
                        {t.usersAdmin.loginAs}
                      </Button>
                    )}
                    {u.isActive && (
                      <Button variant="ghost" size="sm" loading={busyId === u.id} onClick={() => toggleActive(u)}>
                        {t.usersAdmin.deactivate}
                      </Button>
                    )}
                    {u.isActive && ['ADMIN', 'MENTOR', 'MENTEE'].includes(u.role) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={busyId === u.id}
                        disabled={!!busyId}
                        data-testid={`bench-toggle-${u.id}`}
                        onClick={() => (u.participantState === 'BENCHED' ? void bench([u.id], false) : setBenching({ ids: [u.id], who: u.fullName, mentee: u.role === 'MENTEE' }))}
                      >
                        {u.participantState === 'BENCHED' ? t.bench.returnOne : t.bench.benchOne}
                      </Button>
                    )}
                    <div data-keep-open>
                      <RoleConvertButton userId={u.id} fullName={u.fullName} role={u.role} onDone={load} />
                    </div>
                    {/* Offered to grant on an active rep; offered to REVOKE on any row still carrying it. */}
                    {salesBoard && ((u.role === 'MENTOR' && u.isActive) || u.salesDispatcher) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={busyId === u.id}
                        disabled={!!busyId}
                        data-testid={`sales-dispatcher-toggle-${u.id}`}
                        onClick={() => toggleSalesDispatcher(u)}
                      >
                        {u.salesDispatcher ? t.usersAdmin.salesDispatcherRevoke : t.usersAdmin.salesDispatcherGrant}
                      </Button>
                    )}
                    {/* Lead hand-offs (#3979): offered on every active lead owner; on any row still closed, to reopen. */}
                    {salesBoard && (((u.role === 'MENTOR' || u.role === 'ADMIN') && u.isActive) || u.acceptsLeadHandoffs === false) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={busyId === u.id}
                        disabled={!!busyId}
                        data-testid={`lead-handoffs-toggle-${u.id}`}
                        onClick={() => toggleLeadHandoffs(u)}
                      >
                        {u.acceptsLeadHandoffs === false ? t.usersAdmin.leadHandoffsOpen : t.usersAdmin.leadHandoffsClose}
                      </Button>
                    )}
                    {/* Only an active admin may hold the exemption — the endpoint
                        enforces that; the button simply does not offer it to
                        anyone else. */}
                    {u.role === 'ADMIN' && u.isActive && (
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={busyId === u.id}
                        disabled={!!busyId}
                        data-testid={`sso-exempt-toggle-${u.id}`}
                        onClick={() => toggleSsoExempt(u)}
                      >
                        {u.ssoExempt ? t.usersAdmin.ssoExemptRevoke : t.usersAdmin.ssoExemptGrant}
                      </Button>
                    )}
                    {/* Admin accounts are out of scope (the endpoint refuses a
                        peer admin), same rule as reset-password and erase. */}
                    {u.role !== 'ADMIN' && u.id !== session?.user?.id && (
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={busyId === u.id}
                        disabled={!!busyId}
                        data-testid={`force-sign-out-${u.id}`}
                        onClick={() => forceSignOut(u)}
                      >
                        {t.usersAdmin.forceSignOut}
                      </Button>
                    )}
                    {/* Only where there is a factor to clear, and never for an
                        admin target — the endpoint refuses a peer admin (and the
                        caller's own id) whatever the UI shows. */}
                    {u.twoFactorEnabled && u.role !== 'ADMIN' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={busyId === u.id}
                        disabled={!!busyId}
                        data-testid={`reset-2fa-${u.id}`}
                        onClick={() => resetTwoFactor(u)}
                      >
                        {t.usersAdmin.reset2fa}
                      </Button>
                    )}
                    {/* Admin accounts are out of scope (the endpoint refuses them):
                        demote first, or let the owner delete their own account. */}
                    {u.role !== 'ADMIN' && u.id !== session?.user?.id && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-red-600 dark:text-red-400"
                        data-testid={`erase-user-${u.id}`}
                        onClick={() => setEraseId(eraseId === u.id ? null : u.id)}
                      >
                        {t.usersAdmin.erase}
                      </Button>
                    )}
                  </MoreMenu></May>
                </div>
              </div>
              {eraseId === u.id && (
                <div className="mt-3 rounded-lg border border-red-200 dark:border-red-900 p-3">
                  <UserEraseForm
                    userId={u.id}
                    fullName={u.fullName}
                    // Anonymizing keeps the pipeline history, which only means
                    // something for a candidate; other roles get delete or nothing.
                    allowAnonymize={u.role === 'MENTEE'}
                    isMentor={u.role === 'MENTOR'}
                    onCancel={() => setEraseId(null)}
                    onDone={() => { setEraseId(null); load(); }}
                  />
                </div>
              )}
              </div>
            ))}
          </div>
        )}
        <ListPager page={currentPage} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
      </Card>

      {/* Below the list: tiers change rarely, the list is what people come for.
          Not under a list of mentors or companies, which it says nothing about. */}
      {(values.role === 'ALL' || values.role === 'ADMIN') && <div className="mt-6"><May permission="admin.grant"><AdminRolesPanel /></May></div>}
      {benching && (
        <BenchDialog who={benching.who} dated={!salesBoard && benching.mentee} onClose={() => setBenching(null)} onBench={(details) => bench(benching.ids, true, details)} />
      )}
    </div>
  );
}
