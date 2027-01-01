'use client';
import { useLastPage } from '@/lib/useLastPage';
import { ListPager } from '@/components/ui/ListPager';
import { NoMatches } from '@/components/ui/NoMatches';
import { useT } from "@/i18n/client";
import { UpgradePrompt } from '@/components/UpgradePrompt';
import { parseGateBody, type GateInfo } from '@/lib/upgradePrompt';

import { useCallback, useRef, useState, useEffect } from 'react';
import Link from 'next/link';
import { verticalHasCapability } from '@/lib/verticals';
import { MoreMenu } from '@/components/ui/MoreMenu';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { ExportLockedNote } from '@/components/admin/ExportLockedNote';
import { Button } from '@/components/ui/Button';
import { DeleteImpactLines, useDeleteImpact } from '@/components/DeleteImpact';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { COMPANY_SORT_KEYS, DEFAULT_COMPANY_SORT } from '@/lib/companySort';


import { AccountOwnerBar } from '@/components/admin/AccountOwnerBar';
import { interpolate } from '@/lib/interpolate';
import { CompanyForm } from '@/components/forms/CompanyForm';
import { CompanyEntitlements } from '@/components/admin/CompanyEntitlements';
import { NewMarketingLeadDialog } from '@/components/admin/NewMarketingLeadDialog';
import { CompanyVerificationControl, verificationVariant } from '@/components/admin/CompanyVerificationControl';
import { COMPANY_VERIFICATION_STATUSES, isCompanyVerificationStatus } from '@/lib/companyVerification';
import { useVertical } from '@/lib/verticalClient';
import { marketingEmailAllowed, type PermissionRow } from '@/lib/contactPermissionRule';
import { Archive, ArchiveRestore, Building2, Plus, KeyRound, Pencil, Trash2, Search, Sparkles, UserPlus, Download, GitMerge } from 'lucide-react';
import { useAnalyticsEntitlements } from '@/lib/analyticsEntitlementsClient';
import { PhoneFilters } from '@/components/ui/PhoneFilters';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { ListTable, ListViewSwitch, useListView } from '@/components/ui/ListView';
import { SavedViews } from '@/components/SavedViews';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import type { OpenPosition } from '@/lib/openPositions';
import { adminFailure } from '@/lib/adminFailure';
import { ShownError } from '@/lib/apiFailure';
import { useListState, useListScroll, useListWalk } from '@/lib/useListState';
import { knownValue } from '@/lib/listUrlState';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { useConfirmSimilarCompanies } from '@/components/admin/SimilarCompanies';
import { changedFields } from '@/lib/changedFields';
import { sendRequest } from '@/lib/sendRequest';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { OptionsError } from '@/components/ui/OptionsError';
import { useOptions } from '@/lib/useOptions';
import { May } from '@/lib/adminTierClient';
import { FilterChips } from '@/components/ui/FilterChips';
import { useToast } from '@/components/ui/Toast';
import { notArchived } from '@/lib/notArchived';

interface Company {
  id: string;
  name: string;
  /** In the archive: we no longer work with them. */
  archivedAt?: string | null;
  description?: string;
  contactEmail?: string;
  industry?: string;
  logoUrl?: string | null;
  // Open positions — Requisition only (#1875).
  requisitions: OpenPosition[];
  _count: { mentorships: number };
  /** The newest contact over all its records (src/lib/lastContact.ts). */
  lastContactAt?: string | null;
  // The EMAIL row only (#2577), for the permission badge.
  contactPermissions?: PermissionRow[];
  // Employer verification (#1865).
  verificationStatus?: string;
  // Who looks after the account (#4162), MARKETING only.
  accountOwner?: { id: string; fullName: string; isActive: boolean } | null;
  rejectionReason?: string | null;
}

type PermissionFilter = 'all' | 'email';

const PAGE_SIZE = 24;

export default function CompaniesPage() {
  const t = useT();
  const confirmSimilar = useConfirmSimilarCompanies();
  // The manual lead form is the MARKETING product's (#2562): an INTERNSHIP
  // tenant's "lead" is an applicant, with its own intake paths. The route
  // refuses a non-marketing org as well; this only keeps the button honest.
  const vertical = useVertical();
  const isMarketing = vertical === 'MARKETING';
  const canProvisionLogins = verticalHasCapability(vertical, 'placements');
  const [showNewLead, setShowNewLead] = useState(false);
  // `?new=lead` opens the dialog: the launch list's "add your first leads" (#4149).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('new') === 'lead') setShowNewLead(true);
  }, []);
  const [companies, setCompanies] = useState<Company[]>([]);
  // The company <select> below provisions a login and must offer EVERY company,
  // not the page currently on screen — so it reads the same route with `all=1`
  // rather than borrowing the paged list (#2437).
  //
  // ON DEMAND, not on mount. Paging the grid is pointless if the screen behind
  // it still downloads the whole account book on every visit: with 800 accounts
  // that unbounded read is the cost #2437 exists to remove, and it would have
  // been paid by every admin who opened this page and never touched the login
  // form. It now fires the first time the picker is actually used (focus covers
  // both mouse and keyboard), and refreshes afterwards only if it was loaded.
  const [allCompanies, setAllCompanies] = useState<{ id: string; name: string; archivedAt?: string | null }[]>([]);
  const allLoadedRef = useRef(false);
  const [total, setTotal] = useState(0);
  // What the same filters find on the other side of the archive.
  const [elsewhere, setElsewhere] = useState(0);
  // Filters, order and page live in the address (docs/lists.md); `verification`
  // and `source` are also linked to from elsewhere.
  const { values, set, page, setPage } = useListState({
    search: '', sort: DEFAULT_COMPANY_SORT as string, permission: 'all', owner: 'all', source: 'all', verification: 'all', contact: 'all', show: '', page: '1',
  });
  const { search } = values;
  const sort = knownValue(values.sort, COMPANY_SORT_KEYS, DEFAULT_COMPANY_SORT);
  const [view, setView] = useListView('companies');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const permission: PermissionFilter = values.permission === 'email' ? 'email' : 'all';
  // "My accounts" (#2397) — MARKETING only, where an admin can own leads too.
  const owner = knownValue(values.owner, ['me', 'none'] as const, 'all');
  const [selected, setSelected] = useState<string[]>([]);
  const teamOptions = useOptions<{ id: string; fullName: string }>(isMarketing ? '/api/sales/team' : null, 'members');
  const team = teamOptions.items;
  // "From Klaviyo" (docs/integrations/klaviyo.md) — MARKETING only, server-side
  // like the other filters. Pre-set by the new-leads bell's ?source=klaviyo link.
  const source = values.source === 'klaviyo' ? 'klaviyo' : 'all';
  // The verification queue filter (#1865), seeded from `?verification=` so the
  // review list can be linked to.
  const verification = isCompanyVerificationStatus(values.verification) ? values.verification : 'all';
  const contact = values.contact === 'quiet' ? 'quiet' : 'all';
  const show = knownValue(values.show, ['', 'archived'] as const, '');
  const filtered = Boolean(search.trim()) || permission !== 'all' || owner !== 'all' || source !== 'all' || verification !== 'all' || contact !== 'all';
  const [pendingDelete, setPendingDelete] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  // The record the edit dialog is filled from. It is read from
  // GET /api/companies/[id], not borrowed from the paged list row that was
  // clicked: opening a company is the read the access log records (#2433), and
  // that route is where it is recorded. The list row still decides which
  // company the dialog is for, and titles it while the read is in flight.
  const [editingDetail, setEditingDetail] = useState<Company | null>(null);
  const [editLoadFailed, setEditLoadFailed] = useState(false);
  /** Which company the in-flight detail read was asked about. */
  const editForRef = useRef<string | null>(null);
  const [entitlingCompany, setEntitlingCompany] = useState<Company | null>(null);
  const [error, setError] = useState('');
  // The plan's company band (#1752): the upgrade prompt above the list.
  const [gate, setGate] = useState<GateInfo | null>(null);
  const [clCompanyId, setClCompanyId] = useState('');
  const [clEmail, setClEmail] = useState('');
  const [clName, setClName] = useState('');
  const [clMsg, setClMsg] = useState('');
  const [clBusy, setClBusy] = useState(false);
  // The login form is a rare step, so it opens on request: empty from the page
  // header, with its company filled in from that company's own menu.
  const [loginOpen, setLoginOpen] = useState(false);
  const loginPickerRef = useRef<HTMLSelectElement>(null);
  const loginNameRef = useRef<HTMLInputElement>(null);
  const openLogin = (companyId = '') => {
    setClCompanyId(companyId);
    setClMsg('');
    setLoginOpen(true);
    loadPickerOnce();
    // After the form is on the page (it may be open already).
    setTimeout(() => (companyId ? loginNameRef : loginPickerRef).current?.focus(), 0);
  };
  const closeCompanyForm = () => {
    editForRef.current = null;
    setShowForm(false);
    setEditingCompany(null);
    setEditingDetail(null);
    setEditLoadFailed(false);
  };

  // Same tagging as the delete-impact read below: open A, close, open B, and
  // A's slower answer must not fill B's form, one click before a save that
  // would write A's fields onto B.
  const openEdit = async (company: Company) => {
    editForRef.current = company.id;
    setEditingCompany(company);
    setEditingDetail(null);
    setEditLoadFailed(false);
    try {
      const res = await fetch(`/api/companies/${company.id}`);
      if (!res.ok) throw new Error('detail');
      const data = await res.json();
      if (editForRef.current !== company.id) return;
      setEditingDetail(data.company);
    } catch {
      // No silent fallback to the list row: a form that opens anyway would be
      // a company opened without the read that records it.
      if (editForRef.current !== company.id) return;
      setEditLoadFailed(true);
    }
  };
  const companyDialogRef = useModalFocus<HTMLDivElement>(showForm || editingCompany !== null, closeCompanyForm);

  const createCompanyLogin = async () => {
    setClBusy(true);
    setClMsg('');
    try {
      const res = await sendRequest('/api/admin/company-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId: clCompanyId, email: clEmail, fullName: clName }),
      });
      const data = await res.json();
      // A created account whose set-password email never sent is unreachable —
      // say so instead of reporting plain success (#987).
      setClMsg(
        res.ok
          ? data.emailSent === false
            ? t.companiesPage.loginCreatedNoEmail
            : t.companiesPage.loginCreated
          : adminFailure(res, data, t)
      );
      if (res.ok) {
        setClEmail('');
        setClName('');
      }
    } finally {
      setClBusy(false);
    }
  };

  // Search, ordering and paging are all decided by the server (#2436/#2437):
  // the page asks for one page of rows and renders exactly what comes back.
  // There is deliberately no client-side `filter()` or re-sort left — with a
  // page of 24 rows, filtering in the browser would hide matches that are on
  // another page and quietly turn "search" into "search this screen".
  const filterParams = useCallback(() => {
    const params = new URLSearchParams({ sort });
    if (search.trim()) params.set('search', search.trim());
    if (permission === 'email') params.set('permission', 'email');
    if (owner !== 'all') params.set('owner', owner);
    if (source === 'klaviyo') params.set('source', 'klaviyo');
    if (verification !== 'all') params.set('verification', verification);
    if (contact === 'quiet') params.set('contact', 'quiet');
    params.set('archived', show === 'archived' ? '1' : '0');
    return params;
  }, [search, sort, permission, owner, source, verification, contact, show]);

  const beginRequest = useLatestRequest();
  const fetchCompanies = useCallback(async () => {
    const isLatest = beginRequest();
    setLoading(true);
    try {
      const params = filterParams();
      params.set('page', String(page));
      params.set('pageSize', String(PAGE_SIZE));
      const res = await fetch(`/api/companies?${params}`);
      if (!res.ok) throw new Error('load');
      const data = await res.json();
      if (!isLatest()) return;
      setFailed(false);
      // Only what is on screen can be acted on.
      setSelected([]);
      setCompanies(data.companies || []);
      setElsewhere(data.elsewhere ?? 0);
      setTotal(typeof data.total === 'number' ? data.total : (data.companies?.length ?? 0));
    } catch {
      if (isLatest()) setFailed(true);
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, [beginRequest, page, filterParams]);

  const fetchAllCompanies = useCallback(async () => {
    try {
      allLoadedRef.current = true;
      const res = await fetch('/api/companies?all=1&view=names');
      const data = await res.json();
      setAllCompanies(data.companies || []);
    } catch {
      /* The login picker is secondary; the list above already reports failures. */
    }
  }, []);

  /** First use of the picker loads it; later uses reuse what is already there. */
  const loadPickerOnce = useCallback(() => {
    if (!allLoadedRef.current) void fetchAllCompanies();
  }, [fetchAllCompanies]);

  /** A create/update/delete only has to refresh a picker somebody opened. */
  const refreshPickerIfLoaded = useCallback(
    () => (allLoadedRef.current ? fetchAllCompanies() : Promise.resolve()),
    [fetchAllCompanies]
  );

  useEffect(() => {
    const timeout = setTimeout(fetchCompanies, 300);
    return () => clearTimeout(timeout);
  }, [fetchCompanies]);

  // Every company the filters match, not only this page (#4376). The file is
  // built and gated on the server; the button only reflects the answer.
  const entitlements = useAnalyticsEntitlements();
  const canExport = entitlements?.reportExport === true;
  const [exporting, setExporting] = useState(false);
  const exportExcel = async () => {
    setExporting(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/export/companies?${filterParams()}`);
      if (!res.ok) {
        setError(res.status === 403 ? t.common.exportLocked : t.common.error);
        return;
      }
      const { sheets } = await res.json();
      const { exportXlsxSheets } = await import('@/lib/excel');
      await exportXlsxSheets(`companies-${new Date().toISOString().slice(0, 10)}`, sheets);
    } catch {
      setError(t.common.error);
    } finally {
      setExporting(false);
    }
  };

  useListScroll(!loading);
  useListWalk(loading ? null : companies);
  useLastPage(loading || failed ? null : companies, total, PAGE_SIZE, page, setPage);

  const handleCreate = async (data: {
    name: string;
    description?: string;
    contactEmail?: string;
    industry?: string;
  }) => {
    const post = (confirmDuplicate: boolean) => sendRequest('/api/companies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, confirmDuplicate }),
    });
    let res = await post(false);
    let body = res.ok ? null : await res.json();
    const anyway = await confirmSimilar(body);
    if (anyway !== null) {
      // The form stays open with what was typed.
      if (!anyway) return;
      res = await post(true);
      body = res.ok ? null : await res.json();
    }
    if (!res.ok) {
      const wall = parseGateBody(body);
      setGate(wall);
      throw new ShownError(wall ? t.companiesPage.createFailed : adminFailure(res, body, t, { fallback: t.companiesPage.createFailed }));
    }
    setGate(null);
    await Promise.all([fetchCompanies(), refreshPickerIfLoaded()]);
    setShowForm(false);
  };

  const handleUpdate = async (data: {
    name?: string;
    description?: string;
    contactEmail?: string;
    industry?: string;
  }) => {
    if (!editingCompany) return;
    // Only what was changed here: a colleague's edit of another field stays.
    const changes = changedFields(data, editingDetail ?? {});
    if (Object.keys(changes).length === 0) {
      closeCompanyForm();
      return;
    }
    const res = await sendRequest(`/api/companies/${editingCompany.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(changes),
    });
    if (!res.ok) {
      const body = await res.json();
      throw new ShownError(adminFailure(res, body, t, { fallback: t.companiesPage.updateFailed }));
    }
    await Promise.all([fetchCompanies(), refreshPickerIfLoaded()]);
    closeCompanyForm();
  };

  const toast = useToast();
  const archive = async (company: Company, archived: boolean) => {
    setError('');
    const res = await sendRequest(`/api/companies/${company.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ archived }),
    });
    if (!res.ok) {
      setError(adminFailure(res, await res.json(), t, { fallback: t.companiesPage.updateFailed }));
      window.scrollTo({ top: 0 });
      return;
    }
    toast((archived ? t.companiesPage.archiving.archivedDone : t.companiesPage.archiving.restoredDone).replace('{name}', company.name));
    await Promise.all([fetchCompanies(), refreshPickerIfLoaded()]);
  };

  // Deleting an account is the one action on this page that cannot be undone,
  // and the native `confirm()` it used to go through could only repeat the
  // company's name back (#2441). The dialog now states the consequences the
  // schema actually produces — what cascades away with the row, and what stays
  // behind with its company link cleared — with the counts fetched first.
  const dd = t.companiesPage.deleteDialog;

  const impact = useDeleteImpact();

  const askDelete = (company: Company) => {
    setPendingDelete({ id: company.id, name: company.name });
    void impact.ask(`/api/companies/${company.id}/delete-impact`);
  };

  const closeDeleteDialog = () => {
    impact.drop();
    setPendingDelete(null);
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      const res = await sendRequest(`/api/companies/${pendingDelete.id}`, { method: 'DELETE' });
      if (!res.ok) setError(t.common.deleteFailed);
      closeDeleteDialog();
      await Promise.all([fetchCompanies(), refreshPickerIfLoaded()]);
    } finally {
      setDeleting(false);
    }
  };

  // WCAG 4.1.3 (#2864): the list is rewritten in place without moving focus,
  // so the new result count is spoken (debounced) while a filter is active.
  useFilterAnnouncement(!loading && (search.trim() !== '' || permission !== 'all' || owner !== 'all' || source !== 'all') ? resultCountMessage(t.a11y, total) : null);

  const lastContact = (company: Company) =>
    company.lastContactAt ? <RelativeTime date={company.lastContactAt} /> : company._count.mentorships > 0 ? t.listView.neverContacted : t.common.none;

  // One row's checkbox and actions, the same on a card and in the table.
  const rowCheckbox = (company: Company) => isMarketing && team.length > 0 && (
    <input
      type="checkbox"
      className={view === 'table' ? '' : 'mt-1.5 shrink-0'}
      aria-label={interpolate(t.companiesPage.ownerBulk.select, { name: company.name })}
      data-testid={`company-select-${company.id}`}
      checked={selected.includes(company.id)}
      onChange={() => setSelected((s) => (s.includes(company.id) ? s.filter((x) => x !== company.id) : [...s, company.id]))}
    />
  );
  const rowActions = (company: Company) => (
    <div className="flex shrink-0 items-center">
      <May permission="company.write"><button
        onClick={() => void openEdit(company)}
        data-testid={`edit-company-${company.id}`}
        title={t.companiesPage.editCompany}
        aria-label={`${t.companiesPage.editCompany}: ${company.name}`}
        className="inline-flex h-9 w-9 max-lg:h-11 max-lg:w-11 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-800"
      >
        <Pencil className="h-4 w-4" aria-hidden />
      </button>
      <MoreMenu inline label={`${t.companiesPage.moreActions}: ${company.name}`} testId={`company-actions-${company.id}`}>
        <Button variant="ghost" size="sm" onClick={() => setEntitlingCompany(company)}>
          <Sparkles className="h-4 w-4" aria-hidden />
          {t.entitlements.title}
        </Button>
        {canProvisionLogins && (
          <Button variant="ghost" size="sm" onClick={() => openLogin(company.id)} data-testid={`add-company-login-${company.id}`}>
            <KeyRound className="h-4 w-4" aria-hidden />
            {t.companiesPage.addLogin}
          </Button>
        )}
        {/* One company, one JSON file (#2435). A plain link, like the
            account export on /admin/settings: the route answers with
            Content-Disposition, so the browser saves it. */}
        <a
          href={`/api/companies/${company.id}/export`}
          download
          data-testid={`export-company-${company.id}`}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100 max-lg:min-h-11 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          <Download className="h-4 w-4" aria-hidden />
          {t.companiesPage.exportJson}
        </a>
        <Link
          href={`/admin/duplicates?tab=companies&with=${company.id}`}
          data-testid={`merge-company-${company.id}`}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100 max-lg:min-h-11 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          <GitMerge className="h-4 w-4" aria-hidden />
          {t.companiesPage.mergeWith}
        </Link>
        <Button variant="ghost" size="sm" onClick={() => void archive(company, !company.archivedAt)} data-testid={`archive-company-${company.id}`}>
          {company.archivedAt ? <ArchiveRestore className="h-4 w-4" aria-hidden /> : <Archive className="h-4 w-4" aria-hidden />}
          {company.archivedAt ? t.companiesPage.archiving.restoreIt : t.companiesPage.archiving.archiveIt}
        </Button>
        <Button variant="ghost" size="sm" className="text-red-600 dark:text-red-400" onClick={() => askDelete(company)} data-testid={`delete-company-${company.id}`}>
          <Trash2 className="h-4 w-4" aria-hidden />
          {dd.title}
        </Button>
      </MoreMenu></May>
    </div>
  );

  return (
    <div>
      {/* Wraps on a phone: "Unternehmen hinzufügen" next to the title pushed the
          button 9px past the content column in German (#1305). */}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.companiesPage.title}</h1>
          <p className="text-gray-500 mt-1">{t.companiesPage.subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isMarketing && (
            <May permission="company.write"><Button data-testid="new-lead-button" onClick={() => setShowNewLead(true)}>
              <UserPlus className="h-4 w-4" />
              {t.companiesPage.newLead.button}
            </Button></May>
          )}
          <May permission="company.write"><Button variant={isMarketing ? 'outline' : 'primary'} onClick={() => setShowForm(true)}>
            <Plus className="h-4 w-4" />
            {t.companiesPage.addCompany}
          </Button></May>
          {/* Only where the company portal exists (#2348 MKT-2): in a vertical
              without `placements` the API refuses a company login too. */}
          {canProvisionLogins && (
            <May permission="company.write"><Button variant="outline" onClick={() => openLogin()} aria-expanded={loginOpen} data-testid="company-login-open">
              <KeyRound className="h-4 w-4" aria-hidden />
              {t.companiesPage.addLogin}
            </Button></May>
          )}
          <May permission="audit.export">
          <Button
            variant="outline"
            onClick={exportExcel}
            loading={exporting}
            disabled={total === 0 || !canExport}
            title={entitlements && !canExport ? t.common.exportLocked : undefined}
            data-testid="companies-export"
          >
            <Download className="h-4 w-4" />
            {t.companiesPage.exportExcel}
          </Button>
          {entitlements && !canExport && <ExportLockedNote />}
          </May>
        </div>
      </div>

      {isMarketing && showNewLead && (
        <NewMarketingLeadDialog
          onClose={() => setShowNewLead(false)}
          onCreated={() => Promise.all([fetchCompanies(), refreshPickerIfLoaded()]).then(() => undefined)}
          onOpenAccount={(companyId) => {
            setShowNewLead(false);
            // The edit dialog reads the full record from GET /api/companies/[id]
            // (the access-logged read, #2433); the row only has to name it.
            void openEdit({ id: companyId, name: '', requisitions: [], _count: { mentorships: 0 } });
          }}
        />
      )}

      {gate && <UpgradePrompt gate={gate} viewer="admin" className="mb-4" />}
      {error && (
        <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
          {error}
        </div>
      )}

      {canProvisionLogins && loginOpen && (
      <May permission="company.write"><Card className="mb-6" data-testid="company-login-card">
        <CardHeader>
          <div className="flex items-start justify-between gap-2">
            <CardTitle>{t.companiesPage.addLogin}</CardTitle>
            <Button type="button" variant="ghost" size="sm" onClick={() => setLoginOpen(false)} data-testid="company-login-close">{t.common.cancel}</Button>
          </div>
          <CardDescription>{t.companiesPage.addLoginHint}</CardDescription>
        </CardHeader>
        {clMsg && <p role="status" className="text-sm text-gray-700 mb-3">{clMsg}</p>}
        <div className="flex flex-wrap items-end gap-2">
          <select
            ref={loginPickerRef}
            data-testid="company-login-picker"
            aria-label={t.companiesPage.selectCompany}
            value={clCompanyId}
            onChange={(e) => setClCompanyId(e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
          >
            <option value="">{t.companiesPage.selectCompany}</option>
            {notArchived(allCompanies).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            ref={loginNameRef}
            type="text"
            aria-label={t.companiesPage.loginName}
            placeholder={t.companiesPage.loginName}
            maxLength={TEXT_LIMITS.userFullName}
            value={clName}
            onChange={(e) => setClName(e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
          <input
            type="email"
            aria-label={t.companiesPage.loginEmail}
            placeholder={t.companiesPage.loginEmail}
            value={clEmail}
            onChange={(e) => setClEmail(e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
          <Button
            type="button"
            loading={clBusy}
            disabled={!clCompanyId || !clEmail || !clName}
            onClick={createCompanyLogin}
          >
            {t.companiesPage.createLogin}
          </Button>
        </div>
      </Card></May>
      )}

      {/* Create/Edit Modal */}
      {(showForm || editingCompany) && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div
            ref={companyDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="company-form-title"
            tabIndex={-1}
            className="bg-white rounded-2xl p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto"
          >
            <h2 id="company-form-title" className="text-xl font-bold text-gray-900 mb-6">
              {editingCompany ? t.companiesPage.editCompany : t.companiesPage.addCompany}
            </h2>
            {editingCompany && !editingDetail ? (
              editLoadFailed ? (
                <div data-testid="company-edit-load-failed">
                  <p className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
                    {t.companiesPage.openFailed}
                  </p>
                  <Button type="button" variant="outline" onClick={closeCompanyForm}>
                    {t.common.cancel}
                  </Button>
                </div>
              ) : (
                <p className="text-center py-8 text-gray-400" data-testid="company-edit-loading">
                  {t.common.loading}
                </p>
              )
            ) : (
              <CompanyForm
                defaultValues={editingDetail || undefined}
                onSubmit={editingCompany ? handleUpdate : handleCreate}
                onCancel={closeCompanyForm}
                isEditing={!!editingCompany}
                companyId={editingCompany?.id}
                logoUrl={editingDetail?.logoUrl}
              />
            )}
          </div>
        </div>
      )}

      {/* Premium entitlements modal */}
      {entitlingCompany && (
        <CompanyEntitlements
          companyId={entitlingCompany.id}
          companyName={entitlingCompany.name}
          onClose={() => setEntitlingCompany(null)}
        />
      )}

      {/* Delete confirmation (#2441) — replaces the browser's confirm(). */}
      <ConfirmDialog
        open={pendingDelete !== null}
        title={dd.title}
        variant="danger"
        loading={deleting}
        confirmLabel={dd.confirm}
        cancelLabel={t.common.cancel}
        onConfirm={confirmDelete}
        onCancel={closeDeleteDialog}
        message={
          pendingDelete ? (
            <>
              <p>{dd.intro.replace('{name}', pendingDelete.name)}</p>
              <DeleteImpactLines impact={impact} testId="company-delete" />
            </>
          ) : (
            ''
          )
        }
      />

      {/* Search + order. Both are query parameters on /api/companies — the
          search box has its own testid because AdminNav renders a sidebar
          input[type="search"] on every admin page. */}
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="relative max-w-sm flex-1 min-w-[12rem]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input
            type="text"
            data-testid="companies-search"
            aria-label={t.companiesPage.searchPlaceholder}
            placeholder={t.companiesPage.searchPlaceholder}
            value={search}
            onChange={(e) => set({ search: e.target.value })}
            className="pl-10 w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>
        <select
          data-testid="companies-sort"
          aria-label={t.companiesPage.sortLabel}
          value={sort}
          onChange={(e) => set({ sort: e.target.value })}
          className="px-3 py-2.5 border border-gray-300 rounded-lg text-sm"
        >
          {COMPANY_SORT_KEYS.map((key) => (
            <option key={key} value={key}>
              {t.companiesPage.sortOptions[key]}
            </option>
          ))}
        </select>
        <PhoneFilters
          label={t.candidates.filters}
          active={[permission, contact, isMarketing ? owner : verification, isMarketing ? source : 'all'].filter((v) => v !== 'all').length}
          onClear={() => set({ search: '', permission: 'all', owner: 'all', source: 'all', verification: 'all', contact: 'all' })}
        >
        {/* "Has provable e-mail permission" (#2577) — a server-side filter
            like search and sort, never a filter of the page on screen. */}
        <select
          data-testid="companies-permission-filter"
          aria-label={t.companiesPage.permissionFilter.label}
          value={permission}
          onChange={(e) => set({ permission: e.target.value })}
          className="px-3 py-2.5 border border-gray-300 rounded-lg text-sm"
        >
          <option value="all">{t.companiesPage.permissionFilter.all}</option>
          <option value="email">{t.companiesPage.permissionFilter.email}</option>
        </select>
        <select
          data-testid="companies-contact-filter"
          aria-label={t.listView.lastContact}
          value={contact}
          onChange={(e) => set({ contact: e.target.value })}
          className="px-3 py-2.5 border border-gray-300 rounded-lg text-sm"
        >
          <option value="all">{t.listView.lastContact}: {t.common.all}</option>
          <option value="quiet">{t.listView.noRecentContact}</option>
        </select>
        {/* The employer verification queue (#1865): ?verification=PENDING is
            the admin's review list, linkable. Internship only — a MARKETING
            account is not an employer. */}
        {!isMarketing && (
          <select
            data-testid="companies-verification-filter"
            aria-label={t.companiesPage.verification.filterLabel}
            value={verification}
            onChange={(e) => set({ verification: e.target.value })}
            className="px-3 py-2.5 border border-gray-300 rounded-lg text-sm"
          >
            <option value="all">{t.companiesPage.verification.all}</option>
            {COMPANY_VERIFICATION_STATUSES.map((s) => (
              <option key={s} value={s}>{t.companiesPage.verification.statuses[s]}</option>
            ))}
          </select>
        )}
        {isMarketing && (
          <select
            data-testid="companies-owner-filter"
            aria-label={t.companiesPage.ownerFilter.label}
            value={owner}
            onChange={(e) => set({ owner: e.target.value })}
            className="px-3 py-2.5 border border-gray-300 rounded-lg text-sm"
          >
            <option value="all">{t.companiesPage.ownerFilter.all}</option>
            <option value="me">{t.companiesPage.ownerFilter.me}</option>
            <option value="none">{t.companiesPage.ownerFilter.noneActive}</option>
          </select>
        )}
        {isMarketing && (
          <select
            data-testid="companies-source-filter"
            aria-label={t.companiesPage.sourceFilter.label}
            value={source}
            onChange={(e) => set({ source: e.target.value })}
            className="px-3 py-2.5 border border-gray-300 rounded-lg text-sm"
          >
            <option value="all">{t.companiesPage.sourceFilter.all}</option>
            <option value="klaviyo">{t.companiesPage.sourceFilter.klaviyo}</option>
          </select>
        )}
        </PhoneFilters>
        {/* The filter checks the stored row; that its address is still the
            contact e-mail only the badge (and the send gate) can check —
            Prisma cannot compare two columns in a paginated query. */}
        {permission === 'email' && (
          <span className="text-xs text-gray-500" data-testid="companies-permission-hint">
            {t.companiesPage.permissionFilter.emailHint}
          </span>
        )}
        <span className="text-sm text-gray-500" data-testid="companies-total">
          {t.companiesPage.resultCount.replace('{count}', String(total))}
        </span>
        <ListViewSwitch value={view} onChange={setView} />
      </div>
      <div className="mb-6 -mt-3">
        <SavedViews
          storageKey="companies-views"
          surface="companies"
          current={{ search, sort, permission, owner, source, verification, contact, show }}
          // A key the view was saved without applies as "no filter".
          onApply={(f) =>
            set({
              search: f.search || '',
              sort: knownValue(f.sort, COMPANY_SORT_KEYS, DEFAULT_COMPANY_SORT),
              permission: f.permission || 'all',
              owner: f.owner || 'all',
              source: f.source || 'all',
              verification: f.verification || 'all',
              contact: f.contact || 'all',
              show: f.show || '',
            })
          }
        />
      </div>

      {!loading && !failed && (elsewhere > 0 || show !== '') && (
        <div className="mb-6 -mt-3 flex flex-wrap gap-2">
          <FilterChips testId="companies-show" value={show} onChange={(next) => set({ show: next })} options={[
            { value: '', label: t.companiesPage.archiving.current, count: show === '' ? total : elsewhere },
            { value: 'archived', label: t.companiesPage.archiving.archive, count: show === '' ? elsewhere : total },
          ]} />
        </div>
      )}

      <OptionsError of={[teamOptions]} />
      {isMarketing && !loading && companies.length > 0 && team.length > 0 && (
        <AccountOwnerBar
          ids={companies.map((c) => c.id)}
          selected={selected}
          onSelect={setSelected}
          team={team}
          onDone={() => {
            setSelected([]);
            void fetchCompanies();
          }}
        />
      )}

      {/* Companies Grid */}
      {loading ? (
        <div className="text-center py-12 text-gray-400" data-testid="page-loading">{t.common.loading}</div>
      ) : failed ? (
        <LoadErrorCard onRetry={() => void fetchCompanies()} />
      ) : companies.length === 0 && (filtered || show !== '' || elsewhere > 0) ? (
        <Card>
          <NoMatches onClear={!filtered && show === '' ? undefined : () => set({ show: '', search: '', permission: 'all', owner: 'all', source: 'all', verification: 'all', contact: 'all' })} />
        </Card>
      ) : companies.length === 0 ? (
        <Card>
          <EmptyState
            testId="admin-companies"
            icon={Building2}
            role="ADMIN"
            title={t.emptyStates.companies.title}
            byRole={{
              ADMIN: {
                body: t.emptyStates.companies.adminBody,
                // The create form is a dialog on this very page, so the next
                // step is the control the screen already renders.
                action: { label: t.emptyStates.companies.adminCta, onClick: () => setShowForm(true) },
                secondary: isMarketing ? { label: t.emptyStates.importList, href: '/admin/import' } : undefined,
              },
            }}
          />
        </Card>
      ) : view === 'table' ? (
        <ListTable
          testId="companies-table"
          head={
            <>
              {isMarketing && team.length > 0 && <th className="relative w-10"><span className="sr-only">{t.listView.select}</span></th>}
              <th>{t.listView.name}</th>
              <th>{t.listView.industry}</th>
              <th className="hidden lg:table-cell print:table-cell">{t.listView.email}</th>
              {isMarketing ? <th>{t.listView.owner}</th> : <th>{t.listView.verification}</th>}
              <th>{t.listView.lastContact}</th>
              <th className="text-right capitalize">{t.companiesPage.mentorships}</th>
              {!isMarketing && <th className="hidden text-right xl:table-cell print:table-cell">{t.companiesPage.openPositions}</th>}
              <th className="relative print:hidden"><span className="sr-only">{t.listView.actions}</span></th>
            </>
          }
        >
          {companies.map((company) => (
            <tr key={company.id} data-testid={`company-row-${company.id}`} className="hover:bg-gray-50 dark:hover:bg-gray-800">
              {isMarketing && team.length > 0 && <td>{rowCheckbox(company)}</td>}
              <td className="max-w-[18rem]">
                <Link href={`/admin/companies/${company.id}`} data-testid={`company-detail-link-${company.id}`} className="break-words font-medium text-gray-900 hover:text-blue-700 hover:underline dark:text-gray-100 dark:hover:text-blue-300">
                  {company.name}
                </Link>
              </td>
              <td className="break-words">{company.industry || t.common.none}</td>
              <td className="hidden max-w-[16rem] break-words lg:table-cell print:table-cell">
                {company.contactEmail || t.common.none}
                {company.contactEmail && marketingEmailAllowed(company.contactPermissions?.[0], company.contactEmail) && (
                  <Badge variant="success" className="ml-2">{t.companiesPage.permissionBadge}</Badge>
                )}
              </td>
              {isMarketing ? (
                <td className="break-words">
                  {!company.accountOwner ? t.common.none : company.accountOwner.isActive ? company.accountOwner.fullName : interpolate(t.companiesPage.ownerBulk.ownerGone, { name: company.accountOwner.fullName })}
                </td>
              ) : (
                <td>
                  {company.verificationStatus && (
                    <Badge variant={verificationVariant(company.verificationStatus)}>
                      {isCompanyVerificationStatus(company.verificationStatus) ? t.companiesPage.verification.statuses[company.verificationStatus] : company.verificationStatus}
                    </Badge>
                  )}
                </td>
              )}
              <td className="whitespace-nowrap" data-testid={`company-last-contact-${company.id}`}>{lastContact(company)}</td>
              <td className="text-right tabular-nums">{company._count.mentorships}</td>
              {!isMarketing && <td className="hidden text-right tabular-nums xl:table-cell print:table-cell">{company.requisitions.length}</td>}
              <td className="print:hidden"><div className="flex justify-end">{rowActions(company)}</div></td>
            </tr>
          ))}
        </ListTable>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6" data-testid="companies-list">
          {companies.map((company) => (
            <Card key={company.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  {rowCheckbox(company)}
                  <div className="min-w-0 flex-1">
                    {/* The account detail page (#2560). The name is the link: the
                        icon buttons beside it keep their own jobs. */}
                    <CardTitle>
                      <Link
                        href={`/admin/companies/${company.id}`}
                        data-testid={`company-detail-link-${company.id}`}
                        className="hover:text-blue-700 hover:underline"
                      >
                        {company.name}
                      </Link>
                    </CardTitle>
                    {company.industry && (
                      <CardDescription>{company.industry}</CardDescription>
                    )}
                    {isMarketing && company.accountOwner && (
                      <p className="text-xs text-gray-500" data-testid={`company-owner-${company.id}`}>
                        {interpolate(company.accountOwner.isActive ? t.companiesPage.ownerBulk.owner : t.companiesPage.ownerBulk.ownerGone, { name: company.accountOwner.fullName })}
                      </p>
                    )}
                  </div>
                  {rowActions(company)}
                </div>
              </CardHeader>

              {!isMarketing && company.verificationStatus && (
                <CompanyVerificationControl
                  companyId={company.id}
                  status={company.verificationStatus}
                  reason={company.rejectionReason}
                  onChanged={() => void fetchCompanies()}
                />
              )}

              {company.description && (
                <p className="text-sm text-gray-600 mb-4 line-clamp-2">{company.description}</p>
              )}

              {company.contactEmail && (
                <p className="text-xs text-gray-500 mb-3">📧 {company.contactEmail}</p>
              )}
              {company._count.mentorships > 0 && (
                <p className="text-xs text-gray-500 mb-3" data-testid={`company-last-contact-${company.id}`}>🕓 {t.listView.lastContact}: {lastContact(company)}</p>
              )}

              <div className="flex items-center gap-2 mb-4">
                <Badge variant="info">{company._count.mentorships} {t.companiesPage.mentorships}</Badge>
                <Badge variant="default">{company.requisitions.length} {t.companiesPage.positions}</Badge>
                {company.contactEmail &&
                  marketingEmailAllowed(company.contactPermissions?.[0], company.contactEmail) && (
                    <Badge variant="success" data-testid={`company-email-permission-${company.id}`}>
                      {t.companiesPage.permissionBadge}
                    </Badge>
                  )}
              </div>

              {company.requisitions.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">
                    {t.companiesPage.openPositions}
                  </p>
                  <div className="space-y-1.5">
                    {company.requisitions.map((req) => (
                      <div
                        key={req.id}
                        className="flex items-center justify-between gap-2 text-xs bg-gray-50 rounded-lg px-3 py-2"
                      >
                        <span className="min-w-0 font-medium text-gray-700">{req.title}</span>
                        <span className="text-gray-500">
                          {req.filled}/{req.openings}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {!loading && <ListPager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />}
    </div>
  );
}
