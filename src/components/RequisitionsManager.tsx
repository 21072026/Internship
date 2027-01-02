'use client';

import { REQUISITION_STATUSES, RequisitionFormDialog, type RequisitionCompany, type RequisitionOwner, type RequisitionRecord } from '@/components/RequisitionFormDialog';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { SavedViews } from '@/components/SavedViews';
import { PhoneFilters } from '@/components/ui/PhoneFilters';
import { ListPager } from '@/components/ui/ListPager';
import { PageLoading } from '@/components/ui/Skeleton';
import { Plus, Copy, CopyPlus, Globe, Pencil, XCircle, Briefcase, Send } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { ExportCsvLink } from '@/components/admin/ExportCsvLink';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { useT } from '@/i18n/client';
import Link from 'next/link';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { sendRequest } from '@/lib/sendRequest';
import { copyToClipboard } from '@/lib/clipboard';
import { useToast } from '@/components/ui/Toast';
import { useAskedNew } from '@/lib/useAskedNew';
import { useListScroll, useListState, useListWalk } from '@/lib/useListState';
import { knownValue } from '@/lib/listUrlState';
import { useLastPage } from '@/lib/useLastPage';
import { NoMatches } from '@/components/ui/NoMatches';
import { May } from '@/lib/adminTierClient';

type Requisition = RequisitionRecord & {
  publicPath?: string | null; company: RequisitionCompany;
  applications?: { total: number; new: number; leftOpen: number };
};

const badgeVariant: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'info'> = {
  DRAFT: 'default', OPEN: 'success', ON_HOLD: 'warning', FILLED: 'info', CANCELLED: 'danger',
};

const PAGE_SIZE = 20;
export function RequisitionsManager({ admin }: { admin: boolean }) {
  const t = useT();
  const r = t.requisitions;
  const toast = useToast();
  // The path is relative while the page opens on this host.
  const copyLink = async (path: string) => {
    if (await copyToClipboard(new URL(path, window.location.origin).toString())) toast(r.publicLinkCopied);
    else toast(r.publicLinkCopyFailed, 'error');
  };
  const [items, setItems] = useState<Requisition[]>([]);
  const [companies, setCompanies] = useState<RequisitionCompany[]>([]);
  const [owners, setOwners] = useState<RequisitionOwner[]>([]);
  const [total, setTotal] = useState(0);
  const [couldPublish, setCouldPublish] = useState(false);
  // In the address, so a role opened from here leads back to the same rows. The
  // company form links here with `?companyId=` (#1875); a company sees its own only.
  const { values, set, page, setPage } = useListState({ search: '', companyId: '', status: '', page: '1' });
  const { search } = values;
  const companyFilter = admin ? values.companyId : '';
  const statusFilter = knownValue(values.status, ['', ...REQUISITION_STATUSES], '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [closing, setClosing] = useState<Requisition | null>(null);
  const [closeBusy, setCloseBusy] = useState(false);
  // The form over the page: a new role, an old one, or a new one from an old one.
  const [form, setForm] = useState<{ item: RequisitionRecord | null; copy?: boolean; companyId?: string } | null>(null);
  useAskedNew('role', (params) => setForm({ item: null, companyId: params.get('companyId') ?? undefined }));
  // An unread list is not an empty one: no "no open positions yet" under the error.
  const [unread, setUnread] = useState(false);

  const statusLabel = (status: string) => r.statuses[status as keyof typeof r.statuses] ?? status;
  // The filters as the list and its file send them.
  const filterQuery = useMemo(() => {
    const qs = new URLSearchParams();
    if (search.trim()) qs.set('search', search.trim());
    if (companyFilter) qs.set('companyId', companyFilter);
    if (statusFilter) qs.set('status', statusFilter);
    return qs.toString();
  }, [search, companyFilter, statusFilter]);
  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    setLoading(true);
    setError('');
    const qs = new URLSearchParams(filterQuery);
    qs.set('page', String(page));
    qs.set('pageSize', String(PAGE_SIZE));
    try {
      const res = await fetch(`/api/requisitions?${qs}`);
      const data = await res.json();
      if (!res.ok) throw new ShownError(apiFailure(res, data, t, { fallback: r.errors.loadFailed }));
      if (!isLatest()) return;
      setItems(data.requisitions ?? []);
      setUnread(false);
      setCompanies(data.companies ?? []);
      setOwners(data.owners ?? []);
      setTotal(data.total ?? 0);
      setCouldPublish(!!data.couldPublishRoles);
    } catch (e) { if (isLatest()) { setError(shownMessage(e, r.errors.loadFailed)); setUnread(true); setItems([]); } }
    finally { if (isLatest()) setLoading(false); }
  }, [t, page, filterQuery, r.errors.loadFailed, beginRequest]);

  useEffect(() => { void load(); }, [load]);
  useLastPage(loading || error ? null : items, total, PAGE_SIZE, page, setPage);
  useListScroll(!loading);
  useListWalk(loading || error ? null : items);

  const ownerName = (o: NonNullable<Requisition['owner']>) => (o.isActive ? o.fullName : `${o.fullName} (${t.common.accountOff})`);
  const openCreate = () => setForm({ item: null });
  // A draft waits here for the verification; opening it should not take the whole form.
  const [publishing, setPublishing] = useState<string | null>(null);
  const publish = async (item: Requisition) => {
    if (publishing) return;
    setPublishing(item.id);
    setError('');
    const res = await sendRequest(`/api/requisitions/${item.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'OPEN' }) });
    if (res.ok) {
      toast(r.published);
      // Among the drafts the role would vanish from the list it was just published in.
      if (statusFilter === 'DRAFT') set({ status: '' });
      else await load();
    }
    else toast(apiFailure(res, await res.json().catch(() => null), t, { fallback: r.errors.saveFailed, codes: { company_not_verified: r.validation.companyNotVerified } }), 'error');
    setPublishing(null);
  };
  const confirmClose = async () => {
    if (!closing || closeBusy) return;
    setCloseBusy(true);
    const res = await sendRequest(`/api/requisitions/${closing.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'CANCELLED' }) });
    if (res.ok) await load();
    else toast(apiFailure(res, await res.json().catch(() => null), t, { fallback: r.errors.saveFailed }), 'error');
    setCloseBusy(false);
    setClosing(null);
  };

  return <div data-testid={admin ? 'admin-requisitions' : 'company-requisitions'}>
    <div className="flex flex-wrap items-start justify-between gap-3 mb-6">
      <div><h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{r.title}</h1><p className="text-gray-500 dark:text-gray-400 mt-1">{r.subtitle}</p></div>
      <div className="flex flex-wrap items-start gap-2">
        {admin && <ExportCsvLink dataset="requisitions" qs={filterQuery} />}
        <May permission="company.write"><Button onClick={openCreate}><Plus className="h-4 w-4" />{r.create}</Button></May>
      </div>
    </div>
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-5">
      <Input aria-label={r.filters.searchPlaceholder} placeholder={r.filters.searchPlaceholder} value={search} onChange={(e) => set({ search: e.target.value })} />
      <PhoneFilters label={t.common.filters} active={[admin && companyFilter, statusFilter].filter(Boolean).length}>
      {admin && <SearchSelect label={r.company} hideLabel testId="requisitions-filter-company" value={companyFilter} onChange={(companyId) => set({ companyId })} options={[{ value: '', label: r.filters.allCompanies }, ...companies.map((c) => ({ value: c.id, label: c.name }))]} />}
      <Select aria-label={r.status} value={statusFilter} onChange={(e) => set({ status: e.target.value })} options={[{ value: '', label: r.filters.allStatuses }, ...REQUISITION_STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))]} />
      </PhoneFilters>
    </div>
    {admin && <div className="mb-5 -mt-2"><SavedViews storageKey="requisitions-views" surface="requisitions" current={{ search, companyId: companyFilter, status: statusFilter }}
      onApply={(f) => set({ search: f.search || '', companyId: f.companyId || '', status: f.status || '' })} /></div>}
    {error && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</div>}
    {couldPublish && <p className="mb-4 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-gray-800 dark:border-blue-900 dark:text-gray-200" data-testid="requisitions-publish-hint">{r.publishHint} <Link href="/company/profile#public-page" className="font-medium text-blue-700 underline dark:text-blue-300">{r.publishHintLink}</Link></p>}
    {loading ? <PageLoading label={t.common.loading} /> : unread ? <Button type="button" variant="outline" size="sm" onClick={() => void load()} data-testid="requisitions-retry">{t.errorBoundary.retry}</Button> : items.length === 0 && (search.trim() || companyFilter || statusFilter) ? <Card><NoMatches onClear={() => set({ search: '', companyId: '', status: '' })} /></Card> : items.length === 0 ? <Card><EmptyState
        testId="requisitions"
        icon={Briefcase}
        role={admin ? 'ADMIN' : 'COMPANY'}
        title={t.emptyStates.requisitions.title}
        byRole={{
          // The create form is a dialog on this page and both roles may open it,
          // so the next step is the control the screen already renders.
          ADMIN: { body: t.emptyStates.requisitions.adminBody, action: { label: t.emptyStates.requisitions.adminCta, onClick: openCreate } },
          COMPANY: { body: t.emptyStates.requisitions.companyBody, action: { label: t.emptyStates.requisitions.companyCta, onClick: openCreate } },
        }}
      /></Card> :
      <div className="grid grid-cols-1 xl:grid-cols-2 min-[1800px]:grid-cols-3 gap-4">{items.map((item) => <Card key={item.id}>
        <CardHeader><div className="flex min-w-0 items-start justify-between gap-3"><div className="min-w-0"><CardTitle className="break-words">{item.title}</CardTitle><p className="text-sm text-gray-500 dark:text-gray-400">{item.company.name}</p></div><Badge variant={badgeVariant[item.status] ?? 'default'}>{statusLabel(item.status)}</Badge></div></CardHeader>
        <div className="space-y-3 text-sm"><div className="flex flex-wrap gap-x-6 gap-y-1 text-gray-600 dark:text-gray-300"><span>{r.filled}: <strong>{item.filled}/{item.openings}</strong></span>{!!item.applications?.total && <span data-testid={`requisition-applications-${item.id}`}>{r.applications}: <strong>{item.applications.total}</strong>{item.applications.new > 0 && ` (${r.newApplications.replace('{n}', String(item.applications.new))})`}</span>}{!!item.applications?.leftOpen && <span className="font-medium text-amber-700 dark:text-amber-300" data-testid={`requisition-left-open-${item.id}`}>{r.leftOpen.replace('{n}', String(item.applications.leftOpen))}</span>}{item.owner && <span>{r.owner}: {ownerName(item.owner)}</span>}{item.city && <span>{r.city}: {item.city}</span>}</div>
        {Array.isArray(item.requiredSkills) && item.requiredSkills.length > 0 && <div className="flex flex-wrap gap-1">{item.requiredSkills.map((skill) => <Badge key={String(skill)}>{String(skill)}</Badge>)}</div>}
        <div className="flex flex-wrap gap-2"><Link className="inline-flex items-center rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-200" href={admin ? `/admin/requisitions/${item.id}` : `/company/requisitions/${item.id}`} data-testid={`requisition-details-${item.id}`}>{r.details}</Link>{item.publicPath && <a className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-200" href={item.publicPath} data-testid={`requisition-public-${item.id}`}><Globe className="h-4 w-4" aria-hidden="true" />{r.publicPage}</a>}{item.publicPath && <Button size="sm" variant="outline" onClick={() => void copyLink(item.publicPath!)} data-testid={`requisition-copy-link-${item.id}`}><Copy className="h-4 w-4" aria-hidden="true" />{r.copyPublicLink}</Button>}<May permission="company.write">{item.status === 'DRAFT' && item.company.verificationStatus === 'VERIFIED' && <Button size="sm" loading={publishing === item.id} onClick={() => void publish(item)} data-testid={`requisition-publish-${item.id}`}><Send className="h-4 w-4" aria-hidden="true" />{r.publish}</Button>}<Button size="sm" variant="outline" onClick={() => setForm({ item })}><Pencil className="h-4 w-4" />{r.edit}</Button><Button size="sm" variant="ghost" onClick={() => setForm({ item, copy: true })} data-testid={`requisition-copy-${item.id}`}><CopyPlus className="h-4 w-4" aria-hidden="true" />{t.common.makeCopy}</Button>{!['CANCELLED', 'FILLED'].includes(item.status) && <Button size="sm" variant="ghost" onClick={() => setClosing(item)} data-testid={`requisition-close-${item.id}`}><XCircle className="h-4 w-4" />{r.close}</Button>}</May></div></div>
      </Card>)}</div>}
    <ListPager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
    {form && <RequisitionFormDialog admin={admin} item={form.item} copy={form.copy} companyId={form.companyId} companies={companies} owners={owners} onClose={() => setForm(null)}
      onSaved={async () => {
        // A new one (or a copy) is never left behind the filters that are open.
        // Clearing them reads the list again by itself.
        if ((!form.item || form.copy) && filterQuery) set({ search: '', companyId: '', status: '' });
        else await load();
      }} />}
    <ConfirmDialog
      open={!!closing}
      title={r.close}
      message={closing ? r.closeConfirm.replace('{title}', () => closing.title) : ''}
      confirmLabel={r.close}
      cancelLabel={r.closeKeep}
      variant="danger"
      loading={closeBusy}
      onConfirm={() => void confirmClose()}
      onCancel={() => { if (!closeBusy) setClosing(null); }}
    />
  </div>;
}
