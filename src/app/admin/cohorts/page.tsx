'use client';

import { adminFailure } from '@/lib/adminFailure';
import { SortTh, useTableSort } from '@/components/ui/SortTh';
import { NoMatches } from '@/components/ui/NoMatches';
import { useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import Link from 'next/link';
import { Archive, ArchiveRestore, Copy, Pencil, Route, ShieldCheck, Trash2 } from 'lucide-react';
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
import { May } from '@/lib/adminTierClient';

const SHOW = ['', 'archived'] as const;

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
  // The clone dialog (#1643): the source, and the name/term the new programme gets.
  const [cloning, setCloning] = useState<{ id: string; name: string } | null>(null);
  const [cloneName, setCloneName] = useState('');
  const [cloneTerm, setCloneTerm] = useState('');
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    const got = await loadJson<{ cohorts?: Cohort[] }>('/api/cohorts');
    setFailed(got.state !== 'ok');
    if (got.state === 'ok') setCohorts(got.data.cohorts ?? []);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const [gate, setGate] = useState<GateInfo | null>(null);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setNotice(null);
    setSaving(true);
    try {
      const res = await sendRequest('/api/cohorts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, term }),
      });
      if (res.ok) { setName(''); setTerm(''); setGate(null); await load(); }
      // The plan's programme band (#1752) — a prompt instead of a silent no-op.
      else {
        const body = await res.json().catch(() => null);
        const wall = parseGateBody(body);
        setGate(wall);
        if (!wall) setNotice({ tone: 'error', text: adminFailure(res, body ?? {}, t) });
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

  const toast = useToast();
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

  const impact = useDeleteImpact();

  const remove = (c: Cohort) => {
    setPendingDelete({ id: c.id, name: c.name });
    void impact.ask(`/api/cohorts/${c.id}/delete-impact`);
  };

  const startClone = (c: Cohort) => {
    setCloning({ id: c.id, name: c.name });
    setCloneName(suggestCloneName(c.name, t.cohorts.cloneNext));
    setCloneTerm(nextTerm(c.term));
    setNotice(null);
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
        setNotice({ tone: 'ok', text: t.cohorts.cloned.replace('{name}', body.cohort?.name ?? cloneName.trim()) });
        await load();
      } else {
        const body = await res.json().catch(() => null);
        const g = parseGateBody(body);
        if (g) setGate(g);
        else setNotice({ tone: 'error', text: t.cohorts.cloneFailed });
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
      {notice && (
        <p role="status" data-testid="cohort-clone-notice" className={`mb-4 text-sm ${notice.tone === 'ok' ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
          {notice.text}
        </p>
      )}

      <May permission="program.write" wholeOrg><Card className="mb-6 max-w-xl">
        <CardHeader><CardTitle>{t.cohorts.newCohort}</CardTitle></CardHeader>
        <form onSubmit={create} className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[160px]"><Input label={t.cohorts.name} value={name} onChange={(e) => setName(e.target.value)} required /></div>
          <div className="flex-1 min-w-[140px]"><Input label={t.cohorts.term} placeholder={t.cohorts.termPlaceholder} value={term} onChange={(e) => setTerm(e.target.value)} /></div>
          <Button type="submit" loading={saving}>{t.cohorts.create}</Button>
        </form>
      </Card></May>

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
          <div className="overflow-x-auto">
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
                      <td role="cell" className="py-2 text-right whitespace-nowrap">
                        <May permission="program.read" wholeOrg><Link href={`/admin/cohorts/eligibility?programId=${encodeURIComponent(c.id)}`} aria-label={t.eligibility.link} title={t.eligibility.link} data-testid={`cohort-eligibility-${c.id}`} className="text-gray-400 hover:text-blue-600 mr-3"><ShieldCheck className="h-4 w-4 inline" /></Link></May>
                        <Link href={`/admin/programs/${c.id}/journey`} aria-label={t.programJourney.journeyLink} title={t.programJourney.journeyLink} data-testid={`cohort-journey-${c.id}`} className="text-gray-400 hover:text-blue-600 mr-3"><Route className="h-4 w-4 inline" /></Link>
                        <May permission="program.write" wholeOrg><button onClick={() => startClone(c)} disabled={saving} aria-label={t.cohorts.clone} title={t.cohorts.clone} data-testid={`cohort-clone-${c.id}`} className="text-gray-400 hover:text-blue-600 mr-3"><Copy className="h-4 w-4 inline" /></button></May>
                        <May permission="program.write">
                        <button onClick={() => rename(c)} disabled={saving} aria-label={t.common.edit} className="text-gray-400 hover:text-blue-600 mr-3"><Pencil className="h-4 w-4 inline" /></button>
                        <button onClick={() => void archive(c, !c.archivedAt)} disabled={saving} aria-label={c.archivedAt ? t.cohorts.restoreIt : t.cohorts.archiveIt} title={c.archivedAt ? t.cohorts.restoreIt : t.cohorts.archiveIt} data-testid={`cohort-archive-${c.id}`} className="text-gray-400 hover:text-blue-600 mr-3">{c.archivedAt ? <ArchiveRestore className="h-4 w-4 inline" /> : <Archive className="h-4 w-4 inline" />}</button>
                        <button onClick={() => remove(c)} disabled={saving} data-testid={`cohort-delete-${c.id}`} aria-label={t.common.delete} className="text-gray-400 hover:text-red-600"><Trash2 className="h-4 w-4 inline" /></button></May>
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
