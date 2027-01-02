'use client';

import { useLastPage } from '@/lib/useLastPage';
import { ListPager } from '@/components/ui/ListPager';
import { NoMatches } from '@/components/ui/NoMatches';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { PhoneFilters } from '@/components/ui/PhoneFilters';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { Select } from '@/components/ui/Select';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { fillTemplate } from '@/components/ui/fillTemplate';
import { SlaComplianceCard } from '@/components/admin/SlaComplianceCard';
import { useResolvedStages, useStageLabel } from '@/lib/pipelineStagesClient';
import { formatDate } from '@/lib/relativeTime';
import { useLocale, useT } from '@/i18n/client';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { useListState, useListScroll } from '@/lib/useListState';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { useRangePick, withRows } from '@/lib/rangePick';
import { useToast } from '@/components/ui/Toast';
import { useMay } from '@/lib/adminTierClient';

// /admin/sla (#1723) — the work queue of stage deadlines that passed and were
// not yet resolved by a stage move (SlaBreach, #1722), and the compliance rate
// that queue is supposed to push up. Reads GET /api/admin/sla; acknowledges
// through POST /api/admin/sla/acknowledge; snoozes through
// POST /api/admin/sla/[id]/snooze. Every one of those checks ADMIN and scopes
// to the caller's tenant at the route — this page being under /admin is not
// the authorization.

interface Item {
  id: string;
  relationId: string;
  menteeId: string;
  menteeName: string;
  ownerId: string;
  ownerName: string;
  stageKey: string;
  dueAt: string;
  daysPastDue: number;
  level: number;
  acknowledgedAt: string | null;
  snoozedUntil: string | null;
}

interface QueueBody {
  items: Item[];
  total: number;
  page: number;
  pageSize: number;
  owners: { id: string; fullName: string }[];
}

const DAY = 24 * 60 * 60 * 1000;

export default function AdminSlaPage() {
  const t = useT();
  const write = useAdminWrite();
  const toast = useToast();
  const mayAct = useMay('program.write');
  const S = t.slaQueue;
  const locale = useLocale();
  const stages = useResolvedStages();
  const stageLabel = useStageLabel();

  // In the address (docs/lists.md): Back from a record returns to the same queue.
  const { values, set, page, setPage } = useListState({ q: '', stage: '', level: '', owner: '', ack: '', page: '1' });
  const { q, stage, level, owner, ack } = values;
  const [data, setData] = useState<QueueBody | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // A row's id, or 'selected' for all the ticked ones.
  const [snoozing, setSnoozing] = useState<string | null>(null);
  const [snoozeDays, setSnoozeDays] = useState('7');
  const [snoozeReason, setSnoozeReason] = useState('');

  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    setFailed(false);
    const sp = new URLSearchParams();
    if (q.trim()) sp.set('q', q.trim());
    if (stage) sp.set('stage', stage);
    if (level) sp.set('level', level);
    if (owner) sp.set('owner', owner);
    if (ack) sp.set('acknowledged', ack);
    sp.set('page', String(page));
    try {
      const res = await fetch(`/api/admin/sla?${sp}`);
      if (!res.ok) throw new Error(String(res.status));
      const body = await res.json();
      if (!isLatest()) return;
      setData(body);
      setSelected([]);
    } catch {
      if (!isLatest()) return;
      setFailed(true);
    }
  }, [q, stage, level, owner, ack, page, beginRequest]);

  useEffect(() => {
    const id = setTimeout(load, 250);
    return () => clearTimeout(id);
  }, [load]);

  const acknowledge = async (ids: string[]) => {
    if (ids.length === 0) return;
    setBusy(true);
    try {
      await write('/api/admin/sla/acknowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      await load();
    } finally {
      setBusy(false);
    }
  };

  const snooze = async (ids: string[]) => {
    const days = Number(snoozeDays);
    if (!snoozeReason.trim() || !Number.isFinite(days) || days < 1) return;
    setBusy(true);
    try {
      const body = JSON.stringify({ until: new Date(Date.now() + days * DAY).toISOString(), reason: snoozeReason.trim() });
      // One page of rows at most; the first refusal is said and ends it, the rest stay ticked.
      for (const [i, id] of ids.entries()) {
        const res = await write(`/api/admin/sla/${id}/snooze`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
        if (!res.ok) {
          if (i > 0) {
            await load();
            setSelected(ids.slice(i));
          }
          return;
        }
      }
      if (ids.length > 1) toast(S.snoozedCount.replace('{n}', String(ids.length)), 'success');
      setSnoozing(null);
      setSnoozeReason('');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const openIds = (data?.items ?? []).filter((it) => !it.acknowledgedAt).map((it) => it.id);
  const pick = useRangePick(openIds, (rows, on) => setSelected((prev) => withRows(prev, rows, on)));
  const snoozeForm = (ids: string[], key: string) => (
    <div className="mt-2 flex flex-col items-end gap-2">
      <Select
        aria-label={S.snoozeUntil}
        value={snoozeDays}
        onChange={(e) => setSnoozeDays(e.target.value)}
        options={['3', '7', '14', '30'].map((d) => ({ value: d, label: S.daysPastDue.replace('{n}', d) }))}
      />
      <Input
        type="text"
        value={snoozeReason}
        maxLength={500}
        placeholder={S.snoozeReason}
        aria-label={S.snoozeReason}
        data-testid={`sla-snooze-reason-${key}`}
        onChange={(e) => setSnoozeReason(e.target.value)}
      />
      <Button size="sm" disabled={busy || !snoozeReason.trim()} onClick={() => snooze(ids)} data-testid={`sla-snooze-save-${key}`}>
        {S.snoozeSave}
      </Button>
    </div>
  );

  useListScroll(data !== null);
  useLastPage(data?.items, data?.total ?? 0, data?.pageSize ?? 1, page, setPage);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">
          {S.title}
        </h1>
        <p className="text-sm text-gray-500 mt-1">{S.subtitle}</p>
      </div>

      <SlaComplianceCard />

      <Card>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
          <Input
            type="text"
            value={q}
            placeholder={S.filterPlaceholder}
            aria-label={S.filterPlaceholder}
            data-testid="sla-filter"
            onChange={(e) => set({ q: e.target.value })}
          />
          <PhoneFilters label={t.candidates.filters} active={[stage, level, owner, ack].filter(Boolean).length} onClear={() => set({ q: '', stage: '', level: '', owner: '', ack: '' })}>
          <Select
            aria-label={S.colStage}
            data-testid="sla-filter-stage"
            value={stage}
            onChange={(e) => set({ stage: e.target.value })}
            options={[{ value: '', label: S.allStages }, ...stages.map((s) => ({ value: s.key, label: s.label }))]}
          />
          <Select
            aria-label={S.colLevel}
            data-testid="sla-filter-level"
            value={level}
            onChange={(e) => set({ level: e.target.value })}
            options={[
              { value: '', label: S.allLevels },
              { value: '1', label: S.levelMentor },
              { value: '2', label: S.levelAdmin },
            ]}
          />
          <SearchSelect
            label={S.colOwner}
            hideLabel
            testId="sla-filter-owner"
            value={owner}
            onChange={(owner) => set({ owner })}
            options={[{ value: '', label: S.allOwners }, ...(data?.owners ?? []).map((o) => ({ value: o.id, label: o.fullName }))]}
          />
          <Select
            aria-label={S.colState}
            data-testid="sla-filter-ack"
            value={ack}
            onChange={(e) => set({ ack: e.target.value })}
            options={[
              { value: '', label: S.ackAny },
              { value: 'no', label: S.ackNo },
              { value: 'yes', label: S.ackYes },
            ]}
          />
          </PhoneFilters>
        </div>

        {selected.length > 0 && (
          <div className="mb-3">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" loading={busy} onClick={() => acknowledge(selected)} data-testid="sla-ack-selected">
                {fillTemplate(S.acknowledgeSelected, { n: String(selected.length) })}
              </Button>
              <Button size="sm" variant="outline" disabled={busy} aria-expanded={snoozing === 'selected'} onClick={() => setSnoozing(snoozing === 'selected' ? null : 'selected')} data-testid="sla-snooze-selected">
                {fillTemplate(S.snoozeSelected, { n: String(selected.length) })}
              </Button>
            </div>
            {snoozing === 'selected' && <div className="flex justify-start">{snoozeForm(selected, 'selected')}</div>}
          </div>
        )}

        {failed ? (
          <LoadErrorCard onRetry={load} />
        ) : !data ? (
          <SkeletonRows />
        ) : data.items.length === 0 ? (
          q || stage || level || owner || ack ? (
            <NoMatches onClear={() => set({ q: '', stage: '', level: '', owner: '', ack: '' })} />
          ) : (
            <p className="text-sm text-gray-500 py-6 text-center" data-testid="sla-empty">
              {S.empty}
            </p>
          )
        ) : (
          <div className="overflow-x-auto">
            <table role="table" className="stack-table w-full text-sm" data-testid="sla-table">
              <thead role="rowgroup">
                <tr role="row" className="text-left text-xs text-gray-500 border-b border-gray-200 dark:border-gray-700">
                  <td role="cell" className="w-8 py-2 pr-2">
                    {mayAct && openIds.length > 0 && (
                      <input
                        type="checkbox"
                        aria-label={S.selectAll}
                        title={S.selectAll}
                        data-testid="sla-select-all"
                        checked={openIds.every((id) => selected.includes(id))}
                        onChange={(e) => setSelected(e.target.checked ? openIds : [])}
                      />
                    )}
                  </td>
                  <th role="columnheader" className="py-2 pr-3">{S.colName}</th>
                  <th role="columnheader" className="py-2 pr-3">{S.colStage}</th>
                  <th role="columnheader" className="py-2 pr-3">{S.colPastDue}</th>
                  <th role="columnheader" className="py-2 pr-3">{S.colLevel}</th>
                  <th role="columnheader" className="py-2 pr-3">{S.colOwner}</th>
                  <th role="columnheader" className="py-2 pr-3">{S.colState}</th>
                  <td role="cell" className="py-2" />
                </tr>
              </thead>
              <tbody role="rowgroup">
                {data.items.map((it) => (
                  <tr role="row" key={it.id} className="border-b border-gray-100 dark:border-gray-800 align-top" data-testid={`sla-row-${it.id}`}>
                    <td role="cell" className="py-2 pr-2">
                      {mayAct && (
                        <input
                          type="checkbox"
                          aria-label={S.selectRow.replace('{name}', it.menteeName)}
                          checked={selected.includes(it.id)}
                          disabled={!!it.acknowledgedAt}
                          onChange={pick(it.id)}
                        />
                      )}
                    </td>
                    <td role="cell" className="py-2 pr-3">
                      <Link href={`/admin/candidates/${it.menteeId}`} className="text-blue-600 hover:underline">
                        {it.menteeName}
                      </Link>
                    </td>
                    <td role="cell" data-label={S.colStage} className="py-2 pr-3">{stageLabel(it.stageKey)}</td>
                    <td role="cell" data-label={S.colPastDue} className="py-2 pr-3">{fillTemplate(S.daysPastDue, { n: String(it.daysPastDue) })}</td>
                    <td role="cell" data-label={S.colLevel} className="py-2 pr-3">
                      <Badge variant={it.level >= 2 ? 'danger' : 'warning'}>{it.level >= 2 ? S.levelAdmin : S.levelMentor}</Badge>
                    </td>
                    <td role="cell" data-label={S.colOwner} className="py-2 pr-3">{it.ownerName}</td>
                    <td role="cell" data-label={S.colState} className="py-2 pr-3 text-xs text-gray-600 dark:text-gray-400">
                      {it.acknowledgedAt && <div>{S.acknowledged}</div>}
                      {it.snoozedUntil && new Date(it.snoozedUntil).getTime() > Date.now() && (
                        <div>{fillTemplate(S.snoozedUntil, { date: formatDate(it.snoozedUntil, locale) })}</div>
                      )}
                    </td>
                    <td role="cell" className="py-2 text-right whitespace-nowrap">
                      {mayAct && !it.acknowledgedAt && (
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => acknowledge([it.id])} data-testid={`sla-ack-${it.id}`}>
                          {S.acknowledge}
                        </Button>
                      )}{' '}
                      {mayAct && (
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setSnoozing(snoozing === it.id ? null : it.id)} data-testid={`sla-snooze-${it.id}`}>
                          {S.snooze}
                        </Button>
                      )}
                      {mayAct && snoozing === it.id && snoozeForm([it.id], it.id)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && <ListPager page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </Card>
    </div>
  );
}
