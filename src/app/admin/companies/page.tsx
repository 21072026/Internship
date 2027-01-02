'use client';
import { useRangePick, withRows } from '@/lib/rangePick';
import { StillMissing } from '@/components/ui/StillMissing';
import { useLastPage } from '@/lib/useLastPage';
import { ListPager } from '@/components/ui/ListPager';
import { NoMatches } from '@/components/ui/NoMatches';
import { useLocale, useT } from "@/i18n/client";
import { UpgradePrompt } from '@/components/UpgradePrompt';
import { parseGateBody, type GateInfo } from '@/lib/upgradePrompt';

import { useCallback, useRef, useState, useEffect } from 'react';
import Link from 'next/link';
import { verticalHasCapability } from '@/lib/verticals';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { ExportLockedNote } from '@/components/admin/ExportLockedNote';
import { SaveMessage, type SaveResult } from '@/components/ui/SaveMessage';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { COMPANY_SORT_KEYS, DEFAULT_COMPANY_SORT } from '@/lib/companySort';


import { AttributeFilter, attributeCell, attributeColumn, isAttributeColumn, useListAttributes, type AttributeColumn } from '@/components/admin/AttributeFilter';
import { TagChips, TagFilter, type TagOption } from '@/components/TagFilter';
import { SelectMatching } from '@/components/admin/SelectMatching';
import { COMPANY_BATCH_MAX } from '@/lib/companyBatch';
import { CompanyBulkBar } from '@/components/admin/CompanyBulkBar';
import { interpolate } from '@/lib/interpolate';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ui/Toast';
import { CompanyActions, CompanyEditDialog } from '@/components/admin/CompanyActions';
import { CompanyForm } from '@/components/forms/CompanyForm';
import { NewMarketingLeadDialog } from '@/components/admin/NewMarketingLeadDialog';
import { CompanyVerificationControl, verificationVariant } from '@/components/admin/CompanyVerificationControl';
import { COMPANY_VERIFICATION_STATUSES, isCompanyVerificationStatus } from '@/lib/companyVerification';
import { useVertical } from '@/lib/verticalClient';
import { marketingEmailAllowed, type PermissionRow } from '@/lib/contactPermissionRule';
import { Building2, Plus, KeyRound, Search, UserPlus, Download } from 'lucide-react';
import { useAnalyticsEntitlements } from '@/lib/analyticsEntitlementsClient';
import { PhoneFilters } from '@/components/ui/PhoneFilters';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { ColumnPicker, useListColumns } from '@/components/ui/ListColumns';
import { ListTable, ListViewSwitch, useListView } from '@/components/ui/ListView';
import { SavedViews } from '@/components/SavedViews';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import type { OpenPosition } from '@/lib/openPositions';
import { adminFailure } from '@/lib/adminFailure';
import { ShownError } from '@/lib/apiFailure';
import { useListState, useListScroll, useListWalk } from '@/lib/useListState';
import { knownValue } from '@/lib/listUrlState';
import { useAskedNew } from '@/lib/useAskedNew';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { useConfirmSimilarCompanies } from '@/components/admin/SimilarCompanies';
import { sendRequest } from '@/lib/sendRequest';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { OptionsError } from '@/components/ui/OptionsError';
import { attributeLabel } from '@/lib/orgAttributesRule';
import { useOptions } from '@/lib/useOptions';
import { May, useMay, useWholeOrg } from '@/lib/adminTierClient';
import { FilterChips } from '@/components/ui/FilterChips';
import { notArchived } from '@/lib/notArchived';

interface Company {
  id: string;
  name: string;
  /** In the archive: we no longer work with them. */
  archivedAt?: string | null;
  description?: string;
  contactEmail?: string;
  contactName?: string | null;
  contactPhone?: string | null;
  createdAt: string;
  industry?: string;
  logoUrl?: string | null;
  // Open positions — Requisition only (#1875).
  requisitions: OpenPosition[];
  _count: { mentorships: number };
  /** The newest contact over all its records, or with the company itself (docs/last-contact.md). */
  lastContactAt?: string | null;
  // The EMAIL row only (#2577), for the permission badge.
  contactPermissions?: PermissionRow[];
  // Employer verification (#1865).
  verificationStatus?: string;
  // Who looks after the account (#4162), MARKETING only.
  accountOwner?: { id: string; fullName: string; isActive: boolean } | null;
  rejectionReason?: string | null;
  tags?: { tag: TagOption }[];
  attributeValues?: { value: string; attribute: { key: string } }[];
}

type PermissionFilter = 'all' | 'email';

const PAGE_SIZE = 24;

// The table's optional columns, in its order; the name is always there. Without a
// choice those in OWN_COLUMNS show, some of them from a wider screen on.
const COLUMNS = ['industry', 'person', 'email', 'phone', 'owner', 'verification', 'contact', 'mentorships', 'positions', 'tags', 'added'] as const;
type OwnColumn = (typeof COLUMNS)[number];
/** The organisation's own attributes follow the list's columns. */
type Column = OwnColumn | AttributeColumn;
const OWN_COLUMNS: Partial<Record<Column, string>> = {
  industry: '',
  email: 'hidden lg:table-cell print:table-cell',
  owner: '',
  verification: '',
  contact: '',
  mentorships: '',
  positions: 'hidden xl:table-cell print:table-cell',
  tags: 'hidden 2xl:table-cell print:table-cell',
};
const NUMBER_COLUMNS: readonly Column[] = ['mentorships', 'positions'];

export default function CompaniesPage() {
  const t = useT();
  const router = useRouter();
  const toast = useToast();
  const confirmSimilar = useConfirmSimilarCompanies();
  // The manual lead form is the MARKETING product's (#2562): an INTERNSHIP
  // tenant's "lead" is an applicant, with its own intake paths. The route
  // refuses a non-marketing org as well; this only keeps the button honest.
  const vertical = useVertical();
  const isMarketing = vertical === 'MARKETING';
  const canProvisionLogins = verticalHasCapability(vertical, 'placements');
  const [showNewLead, setShowNewLead] = useState(false);
  // The launch list's "add your first leads" (#4149).
  useAskedNew('lead', () => setShowNewLead(true));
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
    search: '', sort: DEFAULT_COMPANY_SORT as string, permission: 'all', owner: 'all', source: 'all', verification: 'all', contact: 'all', tags: '', tagMode: 'or', attr: '', show: '', page: '1',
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
  // Managing the labels needs the whole organisation, as in the candidate list.
  const wholeOrg = useWholeOrg();
  const tagOptions = useOptions<TagOption>(wholeOrg ? '/api/tags' : null, 'tags');
  const tagIds = values.tags.split(',').filter(Boolean);
  const tagMode = values.tagMode === 'and' ? 'and' : 'or';
  const canSelect = useMay('company.write');
  // "From Klaviyo" (docs/integrations/klaviyo.md) — MARKETING only, server-side
  // like the other filters. Pre-set by the new-leads bell's ?source=klaviyo link.
  const source = values.source === 'klaviyo' ? 'klaviyo' : 'all';
  // The verification queue filter (#1865), seeded from `?verification=` so the
  // review list can be linked to.
  const verification = isCompanyVerificationStatus(values.verification) ? values.verification : 'all';
  const contact = values.contact === 'quiet' ? 'quiet' : 'all';
  const show = knownValue(values.show, ['', 'archived'] as const, '');
  // What was picked in one list is not acted on in the other.
  useEffect(() => setSelected([]), [show]);
  const filtered = Boolean(search.trim()) || permission !== 'all' || owner !== 'all' || source !== 'all' || verification !== 'all' || contact !== 'all' || tagIds.length > 0 || values.attr !== '';
  const [showForm, setShowForm] = useState(false);
  useAskedNew('company', () => setShowForm(true));
  // From a row, or "Open existing account" in the new-lead dialog.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  // The plan's company band (#1752): the upgrade prompt above the list.
  const [gate, setGate] = useState<GateInfo | null>(null);
  const [clCompanyId, setClCompanyId] = useState('');
  const [clEmail, setClEmail] = useState('');
  const [clName, setClName] = useState('');
  const [clMsg, setClMsg] = useState<SaveResult | null>(null);
  const [clBusy, setClBusy] = useState(false);
  // The login form is a rare step, so it opens on request: empty from the page
  // header, with its company filled in from that company's own menu.
  const [loginOpen, setLoginOpen] = useState(false);
  const loginPickerRef = useRef<HTMLSelectElement>(null);
  const loginNameRef = useRef<HTMLInputElement>(null);
  const openLogin = (companyId = '') => {
    setClCompanyId(companyId);
    setClMsg(null);
    setLoginOpen(true);
    loadPickerOnce();
    // After the form is on the page (it may be open already).
    setTimeout(() => (companyId ? loginNameRef : loginPickerRef).current?.focus(), 0);
  };
  // The company's own page sends its "create login" here.
  useAskedNew('login', (params) => openLogin(params.get('companyId') ?? ''));

  const closeCompanyForm = () => setShowForm(false);
  const companyDialogRef = useModalFocus<HTMLDivElement>(showForm, closeCompanyForm);

  const createCompanyLogin = async () => {
    setClBusy(true);
    setClMsg(null);
    try {
      const res = await sendRequest('/api/admin/company-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId: clCompanyId, email: clEmail, fullName: clName }),
      });
      const data = await res.json().catch(() => ({}));
      // A created account whose set-password email never sent is unreachable —
      // say so instead of reporting plain success (#987).
      setClMsg(
        res.ok
          ? { ok: data.emailSent !== false, text: data.emailSent === false ? t.companiesPage.loginCreatedNoEmail : t.companiesPage.loginCreated }
          : { ok: false, text: adminFailure(res, data, t) }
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
    if (values.tags) {
      params.set('tags', values.tags);
      params.set('tagMode', tagMode);
    }
    if (values.attr) params.set('attr', values.attr);
    params.set('archived', show === 'archived' ? '1' : '0');
    return params;
  }, [search, sort, permission, owner, source, verification, contact, values.tags, tagMode, values.attr, show]);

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
    const { company: created } = (await res.json()) as { company: { id: string; name: string } };
    setGate(null);
    await Promise.all([fetchCompanies(), refreshPickerIfLoaded()]);
    setShowForm(false);
    // In a long or filtered list the new row may be nowhere in sight.
    toast(interpolate(t.companiesPage.createdNote, { name: created.name }), 'success', { label: t.companiesPage.openCreated, onClick: () => router.push(`/admin/companies/${created.id}`) });
  };

  const reload = async () => {
    await Promise.all([fetchCompanies(), refreshPickerIfLoaded()]);
  };

  // WCAG 4.1.3 (#2864): the list is rewritten in place without moving focus,
  // so the new result count is spoken (debounced) while a filter is active.
  useFilterAnnouncement(!loading && (search.trim() !== '' || permission !== 'all' || owner !== 'all' || source !== 'all' || values.tags !== '' || values.attr !== '') ? resultCountMessage(t.a11y, total) : null);

  const lastContact = (company: Company) =>
    company.lastContactAt ? <RelativeTime date={company.lastContactAt} /> : company._count.mentorships > 0 ? t.listView.neverContacted : t.common.none;

  const pick = useRangePick(companies.map((c) => c.id), (rows, on) => setSelected((s) => withRows(s, rows, on)));
  // One row's checkbox and actions, the same on a card and in the table.
  const rowCheckbox = (company: Company) => canSelect && (
    <input
      type="checkbox"
      className={view === 'table' ? '' : 'mt-1.5 shrink-0'}
      aria-label={interpolate(t.companiesPage.ownerBulk.select, { name: company.name })}
      data-testid={`company-select-${company.id}`}
      checked={selected.includes(company.id)}
      onChange={pick(company.id)}
    />
  );
  const locale = useLocale();
  const attributes = useListAttributes('COMPANY');
  const offered: Column[] = [...COLUMNS.filter((c) => (isMarketing ? c !== 'verification' && c !== 'positions' : c !== 'owner')), ...attributes.items.map(attributeColumn)];
  const [chosenColumns, setChosenColumns] = useListColumns('companies', offered);
  const columns = chosenColumns ?? offered.filter((c) => c in OWN_COLUMNS);
  const columnLabels: Record<string, string> = {
    ...Object.fromEntries(attributes.items.map((a) => [attributeColumn(a), attributeLabel(a, locale)])),
    industry: t.listView.industry,
    person: t.listView.contactPerson,
    email: t.listView.email,
    phone: t.listView.phone,
    owner: t.listView.owner,
    verification: t.listView.verification,
    contact: t.listView.lastContact,
    // The card's "3 mentorships" is written in lower case.
    mentorships: t.companiesPage.mentorships.charAt(0).toUpperCase() + t.companiesPage.mentorships.slice(1),
    positions: t.companiesPage.openPositions,
    tags: t.tags.label,
    added: t.listView.added,
  };
  // Chosen columns may scroll sideways: which company the row is stays in sight.
  const nameClass = chosenColumns ? 'sticky left-0 z-[1] min-w-[9rem] bg-white dark:bg-gray-900 [tr:hover>&]:bg-gray-50 dark:[tr:hover>&]:bg-gray-800' : '';
  const columnClass = (c: Column) => `${chosenColumns ? '' : OWN_COLUMNS[c] ?? ''} ${NUMBER_COLUMNS.includes(c) ? 'text-right tabular-nums' : ''}`;
  const columnCell = (c: Column, company: Company): React.ReactNode => {
    if (isAttributeColumn(c)) return attributeCell(c, company.attributeValues);
    switch (c) {
      case 'industry':
        return company.industry || null;
      case 'person':
        return company.contactName || null;
      case 'email':
        return company.contactEmail ? (
          <>
            {company.contactEmail}
            {marketingEmailAllowed(company.contactPermissions?.[0], company.contactEmail) && (
              <Badge variant="success" className="ml-2">{t.companiesPage.permissionBadge}</Badge>
            )}
          </>
        ) : null;
      case 'phone':
        return company.contactPhone ? <span className="whitespace-nowrap">{company.contactPhone}</span> : null;
      case 'owner':
        return !company.accountOwner ? null : company.accountOwner.isActive ? company.accountOwner.fullName : interpolate(t.companiesPage.ownerBulk.ownerGone, { name: company.accountOwner.fullName });
      case 'verification':
        return company.verificationStatus ? (
          <Badge variant={verificationVariant(company.verificationStatus)}>
            {isCompanyVerificationStatus(company.verificationStatus) ? t.companiesPage.verification.statuses[company.verificationStatus] : company.verificationStatus}
          </Badge>
        ) : '';
      case 'contact':
        return <span className="whitespace-nowrap" data-testid={`company-last-contact-${company.id}`}>{lastContact(company)}</span>;
      case 'mentorships':
        return company._count.mentorships;
      case 'positions':
        return company.requisitions.length;
      case 'tags':
        return company.tags?.length ? <TagChips tags={company.tags.map((x) => x.tag)} testId={`company-tags-${company.id}`} /> : null;
      case 'added':
        return <RelativeTime date={company.createdAt} />;
    }
  };
  const rowActions = (company: Company) => (
    <CompanyActions company={company} onEdit={() => setEditingId(company.id)} onChanged={reload} onDeleted={reload} onAddLogin={() => openLogin(company.id)} />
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
            setEditingId(companyId);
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
        <SaveMessage result={clMsg} className="mb-3" testId="company-login-message" />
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
          <StillMissing
            className="w-full"
            of={[[t.companiesPage.loginCompany, !clCompanyId], [t.companiesPage.loginName, !clName], [t.companiesPage.loginEmail, !clEmail]]}
          />
        </div>
      </Card></May>
      )}

      {editingId && <CompanyEditDialog companyId={editingId} onClose={() => setEditingId(null)} onSaved={reload} />}

      {showForm && (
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
              {t.companiesPage.addCompany}
            </h2>
            <CompanyForm onSubmit={handleCreate} onCancel={closeCompanyForm} />
          </div>
        </div>
      )}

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
          active={[permission, contact, isMarketing ? owner : verification, isMarketing ? source : 'all', values.attr || 'all'].filter((v) => v !== 'all').length}
          onClear={() => set({ search: '', permission: 'all', owner: 'all', source: 'all', verification: 'all', contact: 'all', tags: '', attr: '' })}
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
        <AttributeFilter of={attributes} value={values.attr} onChange={(attr) => set({ attr })} className="sm:w-56" />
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
        {view === 'table' && (
          <ColumnPicker columns={offered.map((key) => ({ key, label: columnLabels[key] }))} shown={columns} chosen={chosenColumns !== null} onChange={setChosenColumns} />
        )}
      </div>
      <div className="mb-6 -mt-3">
        <TagFilter
          tags={tagOptions.items.filter((tag) => tag.companyCount || tagIds.includes(tag.id))}
          selected={tagIds}
          mode={tagMode}
          onToggle={(id) => set({ tags: (tagIds.includes(id) ? tagIds.filter((x) => x !== id) : [...tagIds, id]).join(',') })}
          onModeChange={(mode) => set({ tagMode: mode })}
        />
        <SavedViews
          storageKey="companies-views"
          surface="companies"
          current={{ search, sort, permission, owner, source, verification, contact, tags: values.tags, tagMode, attr: values.attr, show }}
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
              tags: f.tags || '',
              attr: f.attr || '',
              tagMode: f.tagMode === 'and' ? 'and' : 'or',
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

      <OptionsError of={[teamOptions, tagOptions]} />
      {canSelect && !loading && companies.length > 0 && (
        <CompanyBulkBar
          ids={companies.map((c) => c.id)}
          selected={selected}
          onSelect={setSelected}
          team={team}
          tags={tagOptions.items}
          attributes={attributes.items}
          archived={show === 'archived'}
          rest={<SelectMatching path="/api/companies" query={filterParams} rows="companies" ids={companies.map((c) => c.id)} selected={selected} total={total} max={COMPANY_BATCH_MAX} onSelect={setSelected} />}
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
          <NoMatches onClear={!filtered && show === '' ? undefined : () => set({ show: '', search: '', permission: 'all', owner: 'all', source: 'all', verification: 'all', contact: 'all', tags: '', attr: '' })} />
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
          scroll={chosenColumns !== null}
          rowActions
          head={
            <>
              {canSelect && <th className="relative w-10"><span className="sr-only">{t.listView.select}</span></th>}
              <th className={nameClass}>{t.listView.name}</th>
              {columns.map((c) => <th key={c} className={columnClass(c)}>{columnLabels[c]}</th>)}
              <th className="relative print:hidden"><span className="sr-only">{t.listView.actions}</span></th>
            </>
          }
        >
          {companies.map((company) => (
            <tr key={company.id} data-testid={`company-row-${company.id}`} className="hover:bg-gray-50 dark:hover:bg-gray-800">
              {canSelect && <td>{rowCheckbox(company)}</td>}
              <td className={`max-w-[18rem] ${nameClass}`}>
                <Link href={`/admin/companies/${company.id}`} data-testid={`company-detail-link-${company.id}`} className="break-words font-medium text-gray-900 hover:text-blue-700 hover:underline dark:text-gray-100 dark:hover:text-blue-300">
                  {company.name}
                </Link>
              </td>
              {columns.map((c) => <td key={c} className={`max-w-[16rem] break-words ${columnClass(c)}`}>{columnCell(c, company) ?? t.common.none}</td>)}
              <td className="print:hidden"><div className="flex justify-end">{rowActions(company)}</div></td>
            </tr>
          ))}
        </ListTable>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 min-[1800px]:grid-cols-4 gap-6" data-testid="companies-list">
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

              {company.tags && company.tags.length > 0 && (
                <div className="mb-3"><TagChips tags={company.tags.map((x) => x.tag)} testId={`company-tags-${company.id}`} /></div>
              )}

              {company.description && (
                <p className="text-sm text-gray-600 mb-4 line-clamp-2">{company.description}</p>
              )}

              {company.contactEmail && (
                <p className="text-xs text-gray-500 mb-3">📧 {company.contactEmail}</p>
              )}
              {(company._count.mentorships > 0 || company.lastContactAt) && (
                <p className="text-xs text-gray-500 mb-3" data-testid={`company-last-contact-${company.id}`}>🕓 {t.listView.lastContact}: {lastContact(company)}</p>
              )}

              <div className="flex items-center gap-2 mb-4">
                <Badge variant="info">{company._count.mentorships} {t.companiesPage.mentorships}</Badge>
                {(!isMarketing || company.requisitions.length > 0) && (
                  <Badge variant="default">{company.requisitions.length} {t.companiesPage.positions}</Badge>
                )}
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
                        {canProvisionLogins ? (
                          <Link href={`/admin/requisitions/${req.id}`} className="min-w-0 font-medium text-gray-700 hover:text-blue-700 hover:underline">{req.title}</Link>
                        ) : (
                          <span className="min-w-0 font-medium text-gray-700">{req.title}</span>
                        )}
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
