'use client';

import { notArchived } from '@/lib/notArchived';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ListPager } from '@/components/ui/ListPager';
import { PageLoading } from '@/components/ui/Skeleton';
import { Plus, Copy, Globe, Pencil, XCircle, Briefcase, Send } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { ExportCsvLink } from '@/components/admin/ExportCsvLink';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { Textarea } from '@/components/ui/Textarea';
import { useT } from '@/i18n/client';
import Link from 'next/link';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { SkillsField } from '@/components/ui/SkillsField';
import { splitSkillInput, REQUISITION_SKILL_LIMITS } from '@/lib/skills';
import { SCREENING_LIMITS, SCREENING_QUESTION_TYPES, parseScreeningQuestions, type ScreeningQuestion, type ScreeningQuestionType } from '@/lib/screeningQuestions';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { changedFields } from '@/lib/changedFields';
import { sendRequest } from '@/lib/sendRequest';
import { copyToClipboard } from '@/lib/clipboard';
import { useToast } from '@/components/ui/Toast';
import { useListScroll, useListState, useListWalk } from '@/lib/useListState';
import { knownValue } from '@/lib/listUrlState';
import { useLastPage } from '@/lib/useLastPage';
import { NoMatches } from '@/components/ui/NoMatches';
import { May } from '@/lib/adminTierClient';

type Company = { id: string; name: string; verificationStatus?: string; archivedAt?: string | null };
type Owner = { id: string; fullName: string; companyId: string | null };
type Requisition = {
  id: string; companyId: string; title: string; description: string | null; status: string;
  openings: number; filled: number; requiredSkills: unknown; city: string | null;
  workMode: string | null; startDate: string | null; ownerId: string | null;
  screeningQuestions?: unknown;
  publicPath?: string | null; company: Company; owner: { id: string; fullName: string; isActive: boolean } | null;
  applications?: { total: number; new: number; leftOpen: number };
};

const STATUSES = ['DRAFT', 'OPEN', 'ON_HOLD', 'FILLED', 'CANCELLED'] as const;
const badgeVariant: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'info'> = {
  DRAFT: 'default', OPEN: 'success', ON_HOLD: 'warning', FILLED: 'info', CANCELLED: 'danger',
};

// The screening-question editor's draft (#1832): options as one comma-separated line.
type QuestionDraft = { id: string; type: ScreeningQuestionType; en: string; tr: string; de: string; options: string; required: boolean };
const toDraft = (q: ScreeningQuestion): QuestionDraft => ({ id: q.id, type: q.type, en: q.label.en, tr: q.label.tr, de: q.label.de, options: (q.options ?? []).join(', '), required: q.required });
const fromDraft = (d: QuestionDraft): ScreeningQuestion => ({
  id: d.id, type: d.type, label: { en: d.en.trim(), tr: d.tr.trim(), de: d.de.trim() }, required: d.required,
  ...(d.type === 'SELECT' ? { options: d.options.split(',').map((o) => o.trim()).filter(Boolean) } : {}),
});

const PAGE_SIZE = 20;
const emptyForm = { companyId: '', title: '', description: '', status: 'DRAFT', openings: '1', filled: '0', requiredSkills: '', city: '', workMode: '', startDate: '', ownerId: '' };

/** The form as the API takes it. */
const payloadOf = (form: typeof emptyForm, questions: QuestionDraft[]) => ({
  ...form, openings: Number(form.openings), filled: Number(form.filled),
  requiredSkills: splitSkillInput(form.requiredSkills),
  description: form.description || null, city: form.city || null, workMode: form.workMode || null,
  startDate: form.startDate ? new Date(`${form.startDate}T00:00:00.000Z`).toISOString() : null,
  ownerId: form.ownerId || null,
  screeningQuestions: questions.map(fromDraft),
});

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
  const [companies, setCompanies] = useState<Company[]>([]);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [total, setTotal] = useState(0);
  const [couldPublish, setCouldPublish] = useState(false);
  // In the address, so a role opened from here leads back to the same rows. The
  // company form links here with `?companyId=` (#1875); a company sees its own only.
  const { values, set, page, setPage } = useListState({ search: '', companyId: '', status: '', page: '1' });
  const { search } = values;
  const companyFilter = admin ? values.companyId : '';
  const statusFilter = knownValue(values.status, ['', ...STATUSES], '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // The form is a dialog over the page, so its refusal is said inside it (#4195).
  const [formError, setFormError] = useState('');
  const [closing, setClosing] = useState<Requisition | null>(null);
  const [closeBusy, setCloseBusy] = useState(false);
  const [editing, setEditing] = useState<Requisition | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  // An unread list is not an empty one: no "no open positions yet" under the error.
  const [unread, setUnread] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [questions, setQuestions] = useState<QuestionDraft[]>([]);
  const [opened, setOpened] = useState<ReturnType<typeof payloadOf> | null>(null);
  const formDialogRef = useModalFocus<HTMLFormElement>(showForm, () => setShowForm(false));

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

  const availableOwners = useMemo(() => owners.filter((o) => !form.companyId || o.companyId === form.companyId), [owners, form.companyId]);
  const ownerName = (o: NonNullable<Requisition['owner']>) => (o.isActive ? o.fullName : `${o.fullName} (${t.common.accountOff})`);
  // The one who is responsible today stays a choice after leaving: without it
  // the form read "nobody" over a requisition that still names them.
  const goneOwner = editing?.owner && !editing.owner.isActive ? editing.owner : null;
  const openCreate = () => { setFormError(''); setEditing(null); setQuestions([]); setForm({ ...emptyForm, companyId: admin ? '' : companies[0]?.id ?? '' }); setShowForm(true); };
  const openEdit = (item: Requisition) => {
    setFormError('');
    setEditing(item);
    const itsQuestions = parseScreeningQuestions(item.screeningQuestions).map(toDraft);
    const itsForm = {
      companyId: item.companyId, title: item.title, description: item.description ?? '', status: item.status,
      openings: String(item.openings), filled: String(item.filled),
      requiredSkills: Array.isArray(item.requiredSkills) ? item.requiredSkills.join(', ') : '',
      city: item.city ?? '', workMode: item.workMode ?? '', startDate: item.startDate?.slice(0, 10) ?? '', ownerId: item.ownerId ?? '',
    };
    setQuestions(itsQuestions);
    setForm(itsForm);
    setOpened(payloadOf(itsForm, itsQuestions));
    setShowForm(true);
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true); setFormError('');
    const payload = payloadOf(form, questions);
    // A company user's requisition is their own company's: the server knows which.
    // Sending it refused the save when the form was opened before the list had loaded.
    if (editing || !admin) delete (payload as Partial<typeof payload>).companyId;
    // An edit sends only what changed here: an accepted offer may have filled a
    // place, or a colleague changed the status, while the form was open.
    const body = editing && opened ? changedFields(payload, opened) : payload;
    if (Object.keys(body).length === 0) { setShowForm(false); setEditing(null); setSaving(false); return; }
    try {
      const res = await fetch(editing ? `/api/requisitions/${editing.id}` : '/api/requisitions', {
        method: editing ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new ShownError(apiFailure(res, data, t, { fallback: r.errors.saveFailed, codes: { filled_exceeds_openings: r.validation.filledExceedsOpenings, invalid_owner: r.validation.ownerInvalid, company_not_verified: r.validation.companyNotVerified, invalid_required_skills: r.validation.requiredSkillsInvalid } }));
      setShowForm(false); setEditing(null); await load();
    } catch (e) { setFormError(shownMessage(e, r.errors.saveFailed)); }
    finally { setSaving(false); }
  };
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
    else setError(apiFailure(res, await res.json().catch(() => null), t, { fallback: r.errors.saveFailed, codes: { company_not_verified: r.validation.companyNotVerified } }));
    setPublishing(null);
  };
  const confirmClose = async () => {
    if (!closing || closeBusy) return;
    setCloseBusy(true);
    const res = await sendRequest(`/api/requisitions/${closing.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'CANCELLED' }) });
    if (res.ok) await load();
    else setError(apiFailure(res, await res.json().catch(() => null), t, { fallback: r.errors.saveFailed }));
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
      {admin && <SearchSelect label={r.company} hideLabel testId="requisitions-filter-company" value={companyFilter} onChange={(companyId) => set({ companyId })} options={[{ value: '', label: r.filters.allCompanies }, ...companies.map((c) => ({ value: c.id, label: c.name }))]} />}
      <Select aria-label={r.status} value={statusFilter} onChange={(e) => set({ status: e.target.value })} options={[{ value: '', label: r.filters.allStatuses }, ...STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))]} />
    </div>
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
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">{items.map((item) => <Card key={item.id}>
        <CardHeader><div className="flex min-w-0 items-start justify-between gap-3"><div className="min-w-0"><CardTitle className="break-words">{item.title}</CardTitle><p className="text-sm text-gray-500 dark:text-gray-400">{item.company.name}</p></div><Badge variant={badgeVariant[item.status] ?? 'default'}>{statusLabel(item.status)}</Badge></div></CardHeader>
        <div className="space-y-3 text-sm"><div className="flex flex-wrap gap-x-6 gap-y-1 text-gray-600 dark:text-gray-300"><span>{r.filled}: <strong>{item.filled}/{item.openings}</strong></span>{!!item.applications?.total && <span data-testid={`requisition-applications-${item.id}`}>{r.applications}: <strong>{item.applications.total}</strong>{item.applications.new > 0 && ` (${r.newApplications.replace('{n}', String(item.applications.new))})`}</span>}{!!item.applications?.leftOpen && <span className="font-medium text-amber-700 dark:text-amber-300" data-testid={`requisition-left-open-${item.id}`}>{r.leftOpen.replace('{n}', String(item.applications.leftOpen))}</span>}{item.owner && <span>{r.owner}: {ownerName(item.owner)}</span>}{item.city && <span>{r.city}: {item.city}</span>}</div>
        {Array.isArray(item.requiredSkills) && item.requiredSkills.length > 0 && <div className="flex flex-wrap gap-1">{item.requiredSkills.map((skill) => <Badge key={String(skill)}>{String(skill)}</Badge>)}</div>}
        <div className="flex flex-wrap gap-2"><Link className="inline-flex items-center rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-200" href={admin ? `/admin/requisitions/${item.id}` : `/company/requisitions/${item.id}`} data-testid={`requisition-details-${item.id}`}>{r.details}</Link>{item.publicPath && <a className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-200" href={item.publicPath} data-testid={`requisition-public-${item.id}`}><Globe className="h-4 w-4" aria-hidden="true" />{r.publicPage}</a>}{item.publicPath && <Button size="sm" variant="outline" onClick={() => void copyLink(item.publicPath!)} data-testid={`requisition-copy-link-${item.id}`}><Copy className="h-4 w-4" aria-hidden="true" />{r.copyPublicLink}</Button>}<May permission="company.write">{item.status === 'DRAFT' && item.company.verificationStatus === 'VERIFIED' && <Button size="sm" loading={publishing === item.id} onClick={() => void publish(item)} data-testid={`requisition-publish-${item.id}`}><Send className="h-4 w-4" aria-hidden="true" />{r.publish}</Button>}<Button size="sm" variant="outline" onClick={() => openEdit(item)}><Pencil className="h-4 w-4" />{r.edit}</Button>{!['CANCELLED', 'FILLED'].includes(item.status) && <Button size="sm" variant="ghost" onClick={() => setClosing(item)} data-testid={`requisition-close-${item.id}`}><XCircle className="h-4 w-4" />{r.close}</Button>}</May></div></div>
      </Card>)}</div>}
    <ListPager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
    {showForm && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"><form ref={formDialogRef} role="dialog" aria-modal="true" aria-labelledby="requisition-form-title" tabIndex={-1} onSubmit={save} className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-white p-6 dark:bg-gray-900">
      <div className="flex items-center justify-between"><h2 id="requisition-form-title" className="text-xl font-bold text-gray-900 dark:text-gray-100">{editing ? r.edit : r.create}</h2><button type="button" aria-label={r.cancel} onClick={() => setShowForm(false)}><XCircle className="h-5 w-5" /></button></div>
      {admin && !editing && <SearchSelect required label={r.company} testId="requisition-company" value={form.companyId} onChange={(companyId) => setForm({ ...form, companyId, ownerId: '' })} options={notArchived(companies).map((c) => ({ value: c.id, label: c.name }))} placeholder={r.validation.companyRequired} />}
      <Input required label={r.requisitionTitle} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
      <div><label htmlFor="requisitions-manager-description" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">{r.description}</label><Textarea id="requisitions-manager-description" maxLength={2000} showCounter value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3"><Select label={r.status} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} options={STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))} /><Input required type="number" min={1} label={r.openings} value={form.openings} onChange={(e) => setForm({ ...form, openings: e.target.value })} /><Input required type="number" min={0} label={r.filled} value={form.filled} onChange={(e) => setForm({ ...form, filled: e.target.value })} /></div>
      <SkillsField
        label={r.requiredSkills}
        hint={r.skillsHint}
        value={splitSkillInput(form.requiredSkills)}
        onChange={(next) => setForm({ ...form, requiredSkills: next.join(', ') })}
        max={REQUISITION_SKILL_LIMITS.maxSkills}
        maxLength={REQUISITION_SKILL_LIMITS.maxSkillLength}
        testId="requisition-skills"
      />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3"><Input label={r.city} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /><Input label={r.workMode} value={form.workMode} onChange={(e) => setForm({ ...form, workMode: e.target.value })} /><Input type="date" label={r.startDate} value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></div>
      <Select label={r.owner} value={form.ownerId} onChange={(e) => setForm({ ...form, ownerId: e.target.value })} options={[{ value: '', label: r.noOwner }, ...(goneOwner ? [{ value: goneOwner.id, label: ownerName(goneOwner) }] : []), ...availableOwners.map((o) => ({ value: o.id, label: o.fullName }))]} />
      <fieldset className="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-gray-700" data-testid="requisition-screening">
        <legend className="px-1 text-sm font-medium text-gray-700 dark:text-gray-300">{r.screening.title}</legend>
        <p className="text-xs text-gray-600 dark:text-gray-400">{r.screening.hint}</p>
        {questions.map((q, index) => {
          const patch = (change: Partial<QuestionDraft>) => setQuestions((all) => all.map((x, i) => (i === index ? { ...x, ...change } : x)));
          return (
            <div key={q.id} className="space-y-2 rounded-md bg-gray-50 p-2 dark:bg-gray-800/60" data-testid={`requisition-question-${index}`}>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Input label={r.screening.labelEn} lang="en" value={q.en} maxLength={SCREENING_LIMITS.label} onChange={(e) => patch({ en: e.target.value })} data-testid={`requisition-question-${index}-en`} />
                <Input label={r.screening.labelTr} lang="tr" value={q.tr} maxLength={SCREENING_LIMITS.label} onChange={(e) => patch({ tr: e.target.value })} data-testid={`requisition-question-${index}-tr`} />
                <Input label={r.screening.labelDe} lang="de" value={q.de} maxLength={SCREENING_LIMITS.label} onChange={(e) => patch({ de: e.target.value })} data-testid={`requisition-question-${index}-de`} />
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <div className="w-40"><Select label={r.screening.type} value={q.type} onChange={(e) => patch({ type: e.target.value as ScreeningQuestionType })} options={SCREENING_QUESTION_TYPES.map((type) => ({ value: type, label: r.screening.types[type] }))} /></div>
                {q.type === 'SELECT' && <div className="min-w-48 flex-1"><Input label={r.screening.options} value={q.options} onChange={(e) => patch({ options: e.target.value })} /></div>}
                <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={q.required} onChange={(e) => patch({ required: e.target.checked })} />{r.screening.required}</label>
                <Button type="button" variant="outline" size="sm" onClick={() => setQuestions((all) => all.filter((_, i) => i !== index))}>{r.screening.remove}</Button>
              </div>
            </div>
          );
        })}
        <Button type="button" variant="outline" size="sm" disabled={questions.length >= SCREENING_LIMITS.questions}
          onClick={() => setQuestions((all) => [...all, { id: `q${Date.now().toString(36)}${all.length}`, type: 'TEXT', en: '', tr: '', de: '', options: '', required: false }])}
          data-testid="requisition-add-question">{r.screening.add}</Button>
      </fieldset>
      {formError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300" data-testid="requisition-form-error">{formError}</p>}
      <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setShowForm(false)}>{r.cancel}</Button><Button type="submit" loading={saving}>{r.save}</Button></div>
    </form></div>}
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
