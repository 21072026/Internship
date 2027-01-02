'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useCapabilities } from '@/lib/capabilitiesClient';
import { personHref } from '@/lib/personHref';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { NoMatches } from '@/components/ui/NoMatches';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { PageLoading } from '@/components/ui/Skeleton';
import { useT } from '@/i18n/client';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { useMailText } from '@/hooks/useMailText';
import { groupForCategory, isEmailGroupId } from '@/lib/emailGroups';
import { knownValue } from '@/lib/listUrlState';
import { useListState } from '@/lib/useListState';
import { ORG_MAIL_LOG_STATUSES, type OrgMailLogStatus } from '@/lib/orgMailLogRule';

// The org admin's mail log (#3955): every mail to one of the organization's
// people — went out, held for approval, skipped and why, failed. Read from
// GET /api/admin/mail-log (`mail.read`), only this organization's rows. Any
// vertical — a sales org had no way to see whether a mail left at all.

interface Row {
  id: string;
  createdAt: string;
  status: OrgMailLogStatus;
  category: string | null;
  to: string;
  /** Whose address it is; null for one no account of the organization has. */
  person: { id: string; fullName: string; role: string } | null;
  reason: string | null;
}

const VARIANT: Record<OrgMailLogStatus, 'success' | 'danger' | 'default' | 'warning' | 'info'> = {
  SENT: 'success',
  FAILED: 'danger',
  SKIPPED: 'default',
  DEFERRED: 'warning',
  HELD: 'info',
};

export default function OrgMailLogPage() {
  const t = useT();
  const m = t.mailLog;
  const capabilities = { mentorship: useCapabilities().includes('mentorship') };
  const [rows, setRows] = useState<Row[] | null>(null);
  const [categories, setCategories] = useState<{ category: string; count: number }[]>([]);
  const [limited, setLimited] = useState(false);
  const [failed, setFailed] = useState(false);
  const mailText = useMailText();
  // In the address (docs/lists.md). `kind` is an e-mail group, or the bare
  // category of a mail no group claims.
  const { values: list, set: setList } = useListState({ status: '', kind: '', to: '', days: '7' });
  const status = knownValue(list.status, ['', ...ORG_MAIL_LOG_STATUSES], '');
  const days = knownValue(list.days, ['7', '30'], '7');
  const { kind, to } = list;
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const kinds = useMemo(() => {
    const sums = new Map<string, { value: string; name: string; count: number }>();
    for (const c of categories) {
      const value = groupForCategory(c.category) ?? c.category;
      const sum = sums.get(value) ?? { value, name: mailText.kind(c.category), count: 0 };
      sum.count += c.count;
      sums.set(value, sum);
    }
    return [...sums.values()].sort((a, b) => a.name.localeCompare(b.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mailText is rebuilt every render; its words change only with the page's language, which reloads the page.
  }, [categories]);

  useEffect(() => {
    const p = new URLSearchParams({ days });
    if (status) p.set('status', status);
    if (kind) p.set(isEmailGroupId(kind) ? 'group' : 'category', kind);
    if (to.trim()) p.set('to', to.trim());
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/admin/mail-log?${p}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((d) => {
          setRows(d.rows ?? []);
          setCategories(d.categories ?? []);
          setLimited(!!d.limited);
          setFailed(false);
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setFailed(true);
        });
    }, to ? 300 : 0);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [status, kind, to, days, attempt]);

  useFilterAnnouncement(rows && (status || kind || to.trim()) ? resultCountMessage(t.a11y, rows.length) : null);

  const field = 'rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-900';
  return (
    <div className="space-y-4" data-testid="org-mail-log">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{m.title}</h1>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{m.subtitle}</p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col text-xs text-gray-600 dark:text-gray-400">
          {m.filterStatus}
          <select className={field} value={status} onChange={(e) => setList({ status: e.target.value })} data-testid="mail-log-filter-status">
            <option value="">{m.all}</option>
            {ORG_MAIL_LOG_STATUSES.map((s) => (
              <option key={s} value={s}>{m.status[s]}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs text-gray-600 dark:text-gray-400">
          {m.filterCategory}
          <select className={field} value={kind} onChange={(e) => setList({ kind: e.target.value })} data-testid="mail-log-filter-category">
            <option value="">{m.all}</option>
            {kinds.map((k) => (
              <option key={k.value} value={k.value}>{`${k.name} (${k.count})`}</option>
            ))}
            {/* Named by the address, but no mail of that kind in this period. */}
            {kind && !kinds.some((k) => k.value === kind) && <option value={kind}>{isEmailGroupId(kind) ? t.emailGroups[kind].name : kind}</option>}
          </select>
        </label>
        <label className="flex flex-col text-xs text-gray-600 dark:text-gray-400">
          {m.filterTo}
          <input type="text" className={field} value={to} placeholder={m.filterToPlaceholder} onChange={(e) => setList({ to: e.target.value })} data-testid="mail-log-filter-to" />
        </label>
        <div role="group" aria-label={m.filterDays} className="inline-flex rounded-md border border-gray-200 p-0.5 text-sm dark:border-gray-700">
          {(['7', '30'] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days === d}
              onClick={() => setList({ days: d })}
              className={`min-h-9 rounded px-3 font-medium ${days === d ? 'bg-blue-600 text-white' : 'text-gray-600 dark:text-gray-300'}`}
              data-testid={`mail-log-days-${d}`}
            >
              {m.lastDays.replace('{n}', d)}
            </button>
          ))}
        </div>
      </div>

      {failed ? (
        <LoadErrorCard onRetry={retry} />
      ) : rows === null ? (
        <PageLoading label={t.common.loading} />
      ) : rows.length === 0 ? (
        <Card>
          {status || kind || to
            ? <NoMatches onClear={() => setList({ status: '', kind: '', to: '' })} />
            : <p className="py-10 text-center text-gray-500" data-testid="mail-log-empty">{m.empty}</p>}
        </Card>
      ) : (
        <Card padding="sm">
          <div className="overflow-x-auto">
            <table role="table" className="stack-table w-full text-left text-sm" data-testid="mail-log-table">
              <thead role="rowgroup" className="text-xs text-gray-500">
                <tr role="row">
                  <th role="columnheader" className="py-2 pr-3">{m.colWhen}</th>
                  <th role="columnheader" className="py-2 pr-3">{m.colStatus}</th>
                  <th role="columnheader" className="py-2 pr-3">{m.colCategory}</th>
                  <th role="columnheader" className="py-2 pr-3">{m.colTo}</th>
                  <th role="columnheader" className="py-2">{m.colReason}</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {rows.map((r) => (
                  <tr role="row" key={r.id} className="border-t border-gray-100 align-top dark:border-gray-800" data-testid="mail-log-row" data-status={r.status}>
                    <td role="cell" className="whitespace-nowrap py-2 pr-3 text-gray-600 dark:text-gray-400"><RelativeTime date={r.createdAt} /></td>
                    <td role="cell" data-label={m.colStatus} className="py-2 pr-3"><Badge variant={VARIANT[r.status] ?? 'default'}>{m.status[r.status] ?? r.status}</Badge></td>
                    <td role="cell" data-label={m.colCategory} className="py-2 pr-3 text-gray-700 dark:text-gray-300">{mailText.kind(r.category)}</td>
                    <td role="cell" data-label={m.colTo} className="break-all py-2 pr-3 text-gray-800 dark:text-gray-200" data-private>
                      {r.person && (personHref('ADMIN', r.person, capabilities)
                        ? <Link href={personHref('ADMIN', r.person, capabilities)!} className="block break-normal font-medium text-blue-600 hover:underline dark:text-blue-400">{r.person.fullName}</Link>
                        : <span className="block break-normal font-medium">{r.person.fullName}</span>)}
                      {r.to}
                    </td>
                    <td role="cell" data-label={m.colReason} className="py-2 text-xs text-gray-600 dark:text-gray-400">{mailText.reason(r.reason) ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {limited && <p className="mt-2 text-xs text-gray-500">{m.limited}</p>}
        </Card>
      )}
    </div>
  );
}
