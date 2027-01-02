'use client';

import { adminFailure } from '@/lib/adminFailure';
import { SortTh, useTableSort } from '@/components/ui/SortTh';
import { NoMatches } from '@/components/ui/NoMatches';
import { useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { MoreMenu } from '@/components/ui/MoreMenu';
import { NewItemCard, useNewItem } from '@/components/admin/NewItemCard';
import Link from 'next/link';
import { Archive, ArchiveRestore, Award, Columns3, Copy, Megaphone, Pencil, Route, ShieldCheck, Trash2, Users } from 'lucide-react';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { DeleteImpactLines, useDeleteImpact } from '@/components/DeleteImpact';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useT } from '@/i18n/client';
import { UpgradePrompt } from '@/components/UpgradePrompt';
import { parseGateBody, type GateInfo } from '@/lib/upgradePrompt';
import { outcomeStageKeysFrom } from '@/lib/pipeline';
import { useResolvedStages } from '@/lib/pipelineStagesClient';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { nextTerm, suggestCloneName } from '@/lib/programCloneRule';
import { matchesSearch } from '@/lib/searchText';
import { useNumberFormat } from '@/lib/useNumberFormat';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { useAskText } from '@/components/ui/ConfirmProvider';
import { sendRequest } from '@/lib/sendRequest';
import { useListState } from '@/lib/useListState';
import { WaitingLinks } from '@/components/admin/MentorHandover';
import { FilterChips } from '@/components/ui/FilterChips';
import { knownValue } from '@/lib/listUrlState';
import { notArchived } from '@/lib/notArchived';
import { useToast } from '@/components/ui/Toast';
import { saveFile } from '@/lib/saveFile';
import { pdfFilename } from '@/lib/download';
import { May } from '@/lib/adminTierClient';
import { useHasCapability } from '@/lib/capabilitiesClient';
import { CERTIFICATE_MISSING_FILTER } from '@/lib/certificateTemplates';
import { EVALUATION_DUE_FILTER } from '@/lib/evaluationDueRule';

const SHOW = ['', 'archived'] as const;

/** What a programme about to be archived still has open (`/api/cohorts/[id]/open-items`). */
interface OpenItems { running: number; evaluationsDue: number; certificatesMissing: number }

interface Cohort {
  id: string;
  name: string;
  term: string | null;
  archivedAt?: string | null;
  interns: number;
  distribution: Record<string, number>;
  /** Nobody was in contact lately, and the follow-up day has passed: the lists WaitingLinks opens. */
  quietMentees?: number;
  lateMentees?: number;
}

/** A link among the buttons of a row's menu. */
const MENU_LINK = 'flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100 max-lg:min-h-11 dark:text-gray-300 dark:hover:bg-gray-800';

export default function AdminCohortsPage() {
  const t = useT();
  const askText = useAskText();
  const write = useAdminWrite();
  const nf = useNumberFormat();
  const [cohorts, setCohorts] = useState<Cohort[]>([]);
  const [name, setName] = useState('');
  const [term, setTerm] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const { values: { search, sort: order, show: shown }, set } = useListState({ search: '', sort: '', show: '' });
  const [pendingDelete, setPendingDelete] = useState<{ id: string; name: string } | null>(null);
  const [archiving, setArchiving] = useState<{ cohort: Cohort; open: OpenItems } | null>(null);
  const hasEvaluations = useHasCapability('evaluations');
  // The clone dialog (#1643): the source, and the name/term the new programme gets.
  const [cloning, setCloning] = useState<{ id: string; name: string } | null>(null);
  const [cloneName, setCloneName] = useState('');
  const [cloneTerm, setCloneTerm] = useState('');
  const toast = useToast();

  const load = useCallback(async () => {
    const got = await loadJson<{ cohorts?: Cohort[] }>('/api/cohorts');
    setFailed(got.state !== 'ok');
    if (got.state === 'ok') setCohorts(got.data.cohorts ?? []);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const newItem = useNewItem(!loading && !failed && cohorts.length === 0);

  const [gate, setGate] = useState<GateInfo | null>(null);

  // A new one is never left behind the search or the archive tab that is open.
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const res = await sendRequest('/api/cohorts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, term }),
      });
      if (res.ok) { setName(''); setTerm(''); setGate(null); set({ search: '', show: '' }); await load(); }
      // The plan's programme band (#1752) — a prompt instead of a silent no-op.
      else {
        const body = await res.json().catch(() => null);
        const wall = parseGateBody(body);
        setGate(wall);
        if (!wall) toast(adminFailure(res, body ?? {}, t), 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const rename = async (c: Cohort) => {
    const next = await askText({ label: t.cohorts.name, confirmLabel: t.common.save, defaultValue: c.name });
    if (!next || next === c.name) return;
    setSaving(true);
    try {
      const res = await write(`/api/cohorts/${c.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: next }),
      });
      if (res.ok) await load();
    } finally {
      setSaving(false);
    }
  };

  const archive = async (c: Cohort, archived: boolean) => {
    setSaving(true);
    try {
      const res = await write(`/api/cohorts/${c.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archived }),
      });
      if (!res.ok) return;
      toast((archived ? t.cohorts.archivedDone : t.cohorts.restoredDone).replace('{name}', c.name), 'success', archived ? { label: t.common.undo, onClick: () => void archive(c, false) } : undefined);
      await load();
    } finally {
      setSaving(false);
    }
  };

  // What was issued, in one file to print; nothing issued yet is said, not downloaded.
  const downloadCertificates = async (c: Cohort) => {
    setSaving(true);
    try {
      const res = await sendRequest(`/api/cohorts/${c.id}/certificates`);
      if (res.ok) saveFile(await res.blob(), pdfFilename(`${t.cohorts.certificates} ${c.name}`));
      else {
        const body = await res.json().catch(() => ({}));
        toast(body.code === 'no_certificates' ? t.cohorts.certificatesNone.replace('{name}', c.name) : adminFailure(res, body, t), 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  // A programme with something left open says so first, with the lists to finish it in.
  const startArchive = async (c: Cohort) => {
    setSaving(true);
    const got = await loadJson<OpenItems>(`/api/cohorts/${c.id}/open-items`);
    setSaving(false);
    if (got.state === 'ok' && got.data.running + got.data.evaluationsDue + got.data.certificatesMissing > 0) setArchiving({ cohort: c, open: got.data });
    else await archive(c, true);
  };
  const openLists = archiving
    ? [
        { key: 'running', n: archiving.open.running, label: t.cohorts.runningPairs, query: 'status=ACTIVE' },
        { key: 'evaluations', n: hasEvaluations ? archiving.open.evaluationsDue : 0, label: t.relationSchedule.evaluationFilter, query: `attention=${EVALUATION_DUE_FILTER}` },
        { key: 'certificates', n: archiving.open.certificatesMissing, label: t.certificatesBulk.filter, query: `attention=${CERTIFICATE_MISSING_FILTER}` },
      ].filter((item) => item.n > 0)
    : [];

  const impact = useDeleteImpact();

  const remove = (c: Cohort) => {
    setPendingDelete({ id: c.id, name: c.name });
    void impact.ask(`/api/cohorts/${c.id}/delete-impact`);
  };

  const startClone = (c: Cohort) => {
    setCloning({ id: c.id, name: c.name });
    setCloneName(suggestCloneName(c.name, t.cohorts.cloneNext));
    setCloneTerm(nextTerm(c.term));
  };

  const confirmClone = async () => {
    if (!cloning || saving || !cloneName.trim()) return;
    setSaving(true);
    try {
      const res = await sendRequest(`/api/cohorts/${cloning.id}/clone`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cloneName.trim(), term: cloneTerm.trim() || null }),
      });
      if (res.ok) {
        const body = await res.json();
        setGate(null);
        toast(t.cohorts.cloned.replace('{name}', body.cohort?.name ?? cloneName.trim()));
        set({ search: '', show: '' });
        await load();
      } else {
        const body = await res.json().catch(() => null);
        const g = parseGateBody(body);
        if (g) setGate(g);
        else toast(t.cohorts.cloneFailed, 'error');
      }
    } finally {
      setSaving(false);
      setCloning(null);
    }
  };

  const confirmRemove = async () => {
    if (!pendingDelete || saving) return;
    setSaving(true);
    try {
      const res = await write(`/api/cohorts/${pendingDelete.id}`, { method: 'DELETE' });
      if (res.ok) await load();
    } finally {
      setSaving(false);
      setPendingDelete(null);
    }
  };

  // "Hired" is the tenant's own finished stages (#1884, rule #1882), not the two
  // default keys a renamed pipeline does not have — it used to read 0 there.
  const finished = outcomeStageKeysFrom(useResolvedStages()).finished;
  const hiredOf = (d: Record<string, number>) => finished.reduce((n, s) => n + (d[s] || 0), 0);

  const q = search.trim();
  const running = notArchived(cohorts);
  const archivedCount = cohorts.length - running.length;
  const show = knownValue(shown, SHOW, '');
  const filtered = cohorts.filter((c) => Boolean(c.archivedAt) === (show === 'archived') && matchesSearch(q, [c.name]));
  const { rows: ordered, sort } = useTableSort(filtered, {
    name: (c) => c.name, term: (c) => c.term, interns: (c) => c.interns,
    hired: (c) => hiredOf(c.distribution), rate: (c) => (c.interns ? hiredOf(c.distribution) / c.interns : 0),
  }, [order, (next) => set({ sort: next })]);

  // WCAG 4.1.3 (#2864): the list is rewritten in place without moving focus,
  // so the new result count is spoken (debounced) while a filter is active.
  useFilterAnnouncement(!loading && q !== '' ? resultCountMessage(t.a11y, filtered.length) : null);

  return (
    <>
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.cohorts.title}</h1>
        <p className="text-gray-500 mt-1">{t.cohorts.subtitle}</p>
        {/* The rules are the organization's: the page is closed to a scoped admin. */}
        <May permission="program.read" wholeOrg><Link href="/admin/cohorts/eligibility" data-testid="cohort-eligibility-org" className="mt-2 inline-flex items-center gap-1 text-sm text-blue-600 hover:underline">
          <ShieldCheck className="h-4 w-4" /> {t.eligibility.orgLink}</Link></May>
      </div>
      {gate && <UpgradePrompt gate={gate} viewer="admin" className="mb-6" />}

      <May permission="program.write" wholeOrg><NewItemCard item={newItem} title={t.cohorts.newCohort} className="mb-6 max-w-xl">
        <form onSubmit={create} className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[160px]"><Input label={t.cohorts.name} value={name} onChange={(e) => setName(e.target.value)} required /></div>
          <div className="flex-1 min-w-[140px]"><Input label={t.cohorts.term} placeholder={t.cohorts.termPlaceholder} value={term} onChange={(e) => setTerm(e.target.value)} /></div>
          <Button type="submit" loading={saving}>{t.cohorts.create}</Button>
        </form>
      </NewItemCard></May>

      {!loading && cohorts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-4">
          {(archivedCount > 0 || show !== '') && (
            <FilterChips testId="cohort-show" value={show} onChange={(next) => set({ show: next })} options={[
              { value: '', label: t.cohorts.running, count: running.length },
              { value: 'archived', label: t.cohorts.archive, count: archivedCount },
            ]} />
          )}
          <input
            type="search"
            data-testid="cohort-search"
            value={search}
            onChange={(e) => set({ search: e.target.value })}
            aria-label={t.cohorts.searchPlaceholder}
            placeholder={t.cohorts.searchPlaceholder}
            className="w-full sm:w-64 rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>
      )}

      <Card>
        <CardHeader><CardTitle>{t.cohorts.comparison} ({filtered.length})</CardTitle></CardHeader>
        {loading ? (
          <SkeletonRows rows={5} />
        ) : failed ? (
          <LoadErrorLine onRetry={() => void load()} />
        ) : cohorts.length === 0 ? (
          <p className="text-center py-10 text-gray-400">{t.cohorts.none}</p>
        ) : filtered.length === 0 ? (
          <NoMatches onClear={() => set({ search: '', show: '' })} />
        ) : (
          <div>
            <table role="table" className="stack-table w-full text-sm">
              <thead role="rowgroup">
                <tr role="row" className="text-left text-gray-500 border-b border-gray-100">
                  <SortTh sort={sort} by="name" role="columnheader" className="py-2 pr-4">{t.cohorts.name}</SortTh>
                  <SortTh sort={sort} by="term" role="columnheader" className="py-2 pr-4">{t.cohorts.term}</SortTh>
                  <SortTh sort={sort} by="interns" role="columnheader" className="py-2 pr-4">{t.cohorts.interns}</SortTh>
                  <SortTh sort={sort} by="hired" role="columnheader" className="py-2 pr-4">{t.cohorts.hired}</SortTh>
                  <SortTh sort={sort} by="rate" role="columnheader" className="py-2 pr-4">{t.cohorts.hireRate}</SortTh>
                  <td role="cell" className="py-2 text-right" />
                </tr>
              </thead>
              <tbody role="rowgroup">
                {ordered.map((c) => {
                  const hired = hiredOf(c.distribution);
                  const rate = c.interns ? Math.round((hired / c.interns) * 100) : 0;
                  return (
                    <tr role="row" key={c.id} data-testid={`cohort-row-${c.id}`} className="border-b border-gray-50">
                      <td role="cell" className="py-2 pr-4 font-medium text-gray-900">
                        <span className="flex flex-col items-start gap-2">
                          <Link href={`/admin/candidates?cohort=${encodeURIComponent(c.id)}`} data-testid={`cohort-people-${c.id}`} className="hover:text-blue-600 hover:underline">{c.name}</Link>
                          <WaitingLinks person={{ ...c, isActive: true }} by="cohort" />
                        </span>
                      </td>
                      <td role="cell" data-label={t.cohorts.term} data-empty={!c.term || undefined} className="py-2 pr-4 text-gray-500">{c.term || '—'}</td>
                      <td role="cell" data-label={t.cohorts.interns} className="py-2 pr-4">{c.interns}</td>
                      <td role="cell" data-label={t.cohorts.hired} className="py-2 pr-4">{hired}</td>
                      <td role="cell" data-label={t.cohorts.hireRate} className="py-2 pr-4">{nf.rate(rate)}</td>
                      <td role="cell" className="py-2">
                        <div className="relative flex items-center justify-end gap-1">
                          <May permission="program.write"><button type="button" onClick={() => rename(c)} disabled={saving} aria-label={`${t.common.edit}: ${c.name}`} title={t.common.edit} data-testid={`cohort-rename-${c.id}`} className="inline-flex h-9 w-9 max-lg:h-11 max-lg:w-11 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-800"><Pencil className="h-4 w-4" aria-hidden /></button></May>
                          <MoreMenu inline label={`${t.common.moreActions}: ${c.name}`} testId={`cohort-actions-${c.id}`}>
                            <Link href={`/admin/mentorship?status=ACTIVE&program=${encodeURIComponent(c.id)}`} data-testid={`cohort-pairs-${c.id}`} className={MENU_LINK}><Users className="h-4 w-4" aria-hidden />{t.cohorts.runningPairs}</Link>
                            <Link href={`/admin/board?program=${encodeURIComponent(c.id)}`} data-testid={`cohort-board-${c.id}`} className={MENU_LINK}><Columns3 className="h-4 w-4" aria-hidden />{t.nav.board}</Link>
                            <Button variant="ghost" size="sm" onClick={() => void downloadCertificates(c)} disabled={saving} data-testid={`cohort-certificates-${c.id}`}><Award className="h-4 w-4" aria-hidden />{t.cohorts.certificatesFile}</Button>
                            <May permission="content.write" wholeOrg><Link href={`/admin/announcements?cohort=${encodeURIComponent(c.id)}`} data-testid={`cohort-announce-${c.id}`} className={MENU_LINK}><Megaphone className="h-4 w-4" aria-hidden />{t.cohorts.writeTo}</Link></May>
                            <Link href={`/admin/programs/${c.id}/journey`} data-testid={`cohort-journey-${c.id}`} className={MENU_LINK}><Route className="h-4 w-4" aria-hidden />{t.programJourney.journeyLink}</Link>
                            <May permission="program.read" wholeOrg><Link href={`/admin/cohorts/eligibility?programId=${encodeURIComponent(c.id)}`} data-testid={`cohort-eligibility-${c.id}`} className={MENU_LINK}><ShieldCheck className="h-4 w-4" aria-hidden />{t.eligibility.link}</Link></May>
                            <May permission="program.write" wholeOrg><Button variant="ghost" size="sm" onClick={() => startClone(c)} disabled={saving} data-testid={`cohort-clone-${c.id}`}><Copy className="h-4 w-4" aria-hidden />{t.cohorts.clone}</Button></May>
                            <May permission="program.write">
                              <Button variant="ghost" size="sm" onClick={() => void (c.archivedAt ? archive(c, false) : startArchive(c))} disabled={saving} data-testid={`cohort-archive-${c.id}`}>{c.archivedAt ? <ArchiveRestore className="h-4 w-4" aria-hidden /> : <Archive className="h-4 w-4" aria-hidden />}{c.archivedAt ? t.cohorts.restoreIt : t.cohorts.archiveIt}</Button>
                              <Button variant="ghost" size="sm" className="text-red-600 dark:text-red-400" onClick={() => remove(c)} disabled={saving} data-testid={`cohort-delete-${c.id}`}><Trash2 className="h-4 w-4" aria-hidden />{t.common.delete}</Button>
                            </May>
                          </MoreMenu>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
    <ConfirmDialog
      open={cloning !== null}
      title={cloning ? t.cohorts.cloneTitle.replace('{name}', cloning.name) : ''}
      message={
        <div className="space-y-3 text-left" data-testid="cohort-clone-dialog">
          <p className="text-sm text-gray-600 dark:text-gray-300">{t.cohorts.cloneHint}</p>
          <Input label={t.cohorts.name} value={cloneName} maxLength={120} onChange={(e) => setCloneName(e.target.value)} data-testid="cohort-clone-name" required />
          <Input label={t.cohorts.term} value={cloneTerm} maxLength={60} onChange={(e) => setCloneTerm(e.target.value)} data-testid="cohort-clone-term" />
        </div>
      }
      cancelLabel={t.common.cancel}
      confirmLabel={t.cohorts.cloneConfirm}
      loading={saving}
      confirmDisabled={!cloneName.trim()}
      onConfirm={confirmClone}
      onCancel={() => setCloning(null)}
    />
    <ConfirmDialog
      open={archiving !== null}
      title={archiving ? t.cohorts.archiveOpenTitle.replace('{name}', archiving.cohort.name) : ''}
      message={
        <div className="space-y-2 text-left" data-testid="cohort-archive-open">
          <p>{t.cohorts.archiveOpenIntro}</p>
          <ul className="list-disc space-y-1 pl-5">
            {openLists.map((item) => (
              <li key={item.key}>
                <Link href={`/admin/mentorship?program=${encodeURIComponent(archiving?.cohort.id ?? '')}&${item.query}`} data-testid={`cohort-open-${item.key}`} className="text-blue-600 hover:underline dark:text-blue-400">{item.label}: {item.n}</Link>
              </li>
            ))}
          </ul>
        </div>
      }
      cancelLabel={t.common.cancel}
      confirmLabel={t.cohorts.archiveAnyway}
      loading={saving}
      onConfirm={() => { const c = archiving?.cohort; setArchiving(null); if (c) void archive(c, true); }}
      onCancel={() => setArchiving(null)}
    />
    <ConfirmDialog
      open={pendingDelete !== null}
      message={
        pendingDelete ? (
          <>
            <p>{t.cohorts.confirmDelete.replace('{name}', pendingDelete.name)}</p>
            <DeleteImpactLines impact={impact} testId="cohort-delete" />
          </>
        ) : (
          ''
        )
      }
      cancelLabel={t.common.cancel}
      confirmLabel={t.common.delete}
      variant="danger"
      loading={saving}
      onConfirm={confirmRemove}
      onCancel={() => setPendingDelete(null)}
    />
    </>
  );
}
