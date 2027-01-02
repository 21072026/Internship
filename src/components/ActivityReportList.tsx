'use client';

import { PersonHoverCard } from '@/components/PersonHoverCard';
import { Card } from '@/components/ui/Card';
import { FilterChips } from '@/components/ui/FilterChips';
import { NoMatches } from '@/components/ui/NoMatches';
import { useLongList } from '@/components/ui/ShortList';
import { SortTh, useTableSort, type TableSort } from '@/components/ui/SortTh';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { resultCountMessage, useFilterAnnouncement } from '@/hooks/useFilterAnnouncement';
import { useLocale, useT } from '@/i18n/client';
import type { MenteeActivity } from '@/lib/activityReport';
import { formatDuration } from '@/lib/durationText';
import { knownValue } from '@/lib/listUrlState';
import { matchesSearch } from '@/lib/searchText';
import { useListState } from '@/lib/useListState';

const CARDS_UP_TO = 3;
const SHOW = ['', 'active', 'inactive'] as const;

/** The people of the activity report: who did nothing is one click, one person a word. */
export function ActivityReportList({ items }: { items: MenteeActivity[] }) {
  const t = useT();
  const locale = useLocale();
  const a = t.activityReport;
  const { values, set } = useListState({ show: '', search: '' });
  const show = knownValue(values.show, SHOW, '');
  const query = values.search.trim();
  const found = items.filter((m) => matchesSearch(query, [m.menteeName]));
  const within = (s: (typeof SHOW)[number]) => found.filter((m) => !s || m.active === (s === 'active'));
  const shown = within(show);
  // A few people read well as cards; a programme is compared in a table.
  const table = items.length > CARDS_UP_TO;
  const { rows, sort } = useTableSort(shown, {
    name: (m) => m.menteeName,
    login: (m) => m.lastLoginAt,
    time: (m) => m.timeOnSiteSec,
    pages: (m) => m.pageViews,
    goals: (m) => m.goalsCompleted,
    interactions: (m) => m.interactions,
    meetings: (m) => m.meetings,
    stages: (m) => m.pipelineChanges,
    messages: (m) => m.messagesSent + m.messagesReceived,
  });
  const list = useLongList(rows, { step: 50, testId: 'activity-more' });
  useFilterAnnouncement(show || query ? resultCountMessage(t.a11y, shown.length) : null);

  const loginText = (m: MenteeActivity): string => {
    if (m.daysSinceLogin === null) return a.neverLoggedIn;
    if (m.daysSinceLogin <= 0) return a.loggedInToday;
    return a.daysSinceLogin.replace('{n}', String(m.daysSinceLogin));
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <FilterChips
          testId="activity-show"
          value={show}
          options={SHOW.map((s) => ({ value: s, label: s === '' ? a.everybody : a[s], count: within(s).length }))}
          onChange={(next) => set({ show: next })}
        />
        {(items.length > 8 || query) && (
          <input
            type="search"
            value={values.search}
            onChange={(e) => set({ search: e.target.value })}
            aria-label={t.common.searchPerson}
            placeholder={t.common.searchPerson}
            data-testid="activity-search"
            className="w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-900 sm:ml-auto sm:w-64"
          />
        )}
      </div>
      {shown.length === 0 ? (
        <Card><NoMatches onClear={() => set({ show: '', search: '' })} /></Card>
      ) : (
        <div className="space-y-4">
          {table ? <ActivityTable rows={list.shown} sort={sort} loginText={loginText} /> : list.shown.map((m) => (
            <Card key={m.menteeId} data-testid="activity-card" className={m.active ? undefined : 'opacity-75'}>
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between mb-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <PersonHoverCard personId={m.menteeId} name={m.menteeName} role="MENTEE" className="min-w-0 font-semibold text-gray-900 dark:text-gray-100" />
                  {!m.active && (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">{a.inactive}</span>
                  )}
                </div>
                <span className={`text-xs ${m.daysSinceLogin !== null && m.daysSinceLogin >= 7 ? 'text-amber-700 dark:text-amber-400 font-medium' : 'text-gray-500'}`}>
                  {loginText(m)}
                  {m.lastLoginAt && (
                    <>
                      {' · '}
                      <RelativeTime date={m.lastLoginAt} locale={locale} />
                    </>
                  )}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3 lg:grid-cols-7">
                <Metric label={a.metrics.timeOnSite} value={formatDuration(m.timeOnSiteSec, locale)} />
                <Metric label={a.metrics.pages} value={m.pageViews} />
                <Metric label={a.metrics.goalsDone} value={m.goalsCompleted} />
                <Metric label={a.metrics.interactions} value={m.interactions} />
                <Metric label={a.metrics.meetings} value={m.meetings} />
                <Metric label={a.metrics.pipeline} value={m.pipelineChanges} />
                <Metric label={a.metrics.messages} value={`${m.messagesSent}/${m.messagesReceived}`} />
              </div>

              {m.topPages.length > 0 && (
                <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-800">
                  <p className="text-xs font-medium text-gray-500 mb-1.5">{a.topPages}</p>
                  <ul className="flex flex-wrap gap-2">
                    {m.topPages.map((p) => (
                      <li key={p.path} className="text-xs bg-gray-50 dark:bg-gray-800 rounded px-2 py-1 text-gray-600 dark:text-gray-300">
                        <span className="font-mono">{p.path}</span>
                        <span className="text-gray-400"> · {p.views}× · {formatDuration(p.seconds, locale)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          ))}
          {list.more}
        </div>
      )}
    </>
  );
}

type Column = 'name' | 'login' | 'time' | 'pages' | 'goals' | 'interactions' | 'meetings' | 'stages' | 'messages';

function ActivityTable({ rows, sort, loginText }: { rows: readonly MenteeActivity[]; sort: TableSort<Column>; loginText: (m: MenteeActivity) => string }) {
  const locale = useLocale();
  const a = useT().activityReport;
  const metrics: { by: Column; label: string; value: (m: MenteeActivity) => string | number }[] = [
    { by: 'time', label: a.metrics.timeOnSite, value: (m) => formatDuration(m.timeOnSiteSec, locale) },
    { by: 'pages', label: a.metrics.pages, value: (m) => m.pageViews },
    { by: 'goals', label: a.metrics.goalsDone, value: (m) => m.goalsCompleted },
    { by: 'interactions', label: a.metrics.interactions, value: (m) => m.interactions },
    { by: 'meetings', label: a.metrics.meetings, value: (m) => m.meetings },
    { by: 'stages', label: a.metrics.pipeline, value: (m) => m.pipelineChanges },
    { by: 'messages', label: a.metrics.messages, value: (m) => `${m.messagesSent}/${m.messagesReceived}` },
  ];
  return (
    <Card className="overflow-x-auto" tabIndex={0} role="region" aria-label={a.title}>
      <table role="table" className="stack-table w-full text-sm" data-testid="activity-table">
        <thead role="rowgroup">
          <tr role="row" className="border-b border-gray-200 text-left align-bottom text-xs text-gray-500 dark:border-gray-800">
            <SortTh role="columnheader" scope="col" sort={sort} by="name" className="py-2 pr-3 font-medium">{a.person}</SortTh>
            <SortTh role="columnheader" scope="col" sort={sort} by="login" className="py-2 pr-3 font-medium">{a.lastLogin}</SortTh>
            {metrics.map((c) => <SortTh key={c.by} role="columnheader" scope="col" sort={sort} by={c.by} className="py-2 pr-3 font-medium">{c.label}</SortTh>)}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((m) => (
            <tr key={m.menteeId} role="row" className="border-b border-gray-100 align-top last:border-0 dark:border-gray-800" data-testid="activity-card">
              <td role="cell" className="py-2 pr-3">
                <span className="flex flex-wrap items-center gap-2">
                  <PersonHoverCard personId={m.menteeId} name={m.menteeName} role="MENTEE" className="min-w-0 font-medium text-gray-900 dark:text-gray-100" />
                  {!m.active && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">{a.inactive}</span>}
                </span>
                {m.topPages.length > 0 && (
                  <details className="mt-1 text-xs text-gray-500">
                    <summary className="cursor-pointer">{a.topPages}</summary>
                    <ul className="mt-1 space-y-0.5">
                      {m.topPages.map((p) => (
                        <li key={p.path} className="break-all"><span className="font-mono">{p.path}</span> · {p.views}× · {formatDuration(p.seconds, locale)}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </td>
              <td role="cell" data-label={a.lastLogin} className={`py-2 pr-3 ${m.daysSinceLogin !== null && m.daysSinceLogin >= 7 ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-gray-500'}`}>
                {m.lastLoginAt ? <RelativeTime date={m.lastLoginAt} locale={locale} /> : loginText(m)}
              </td>
              {metrics.map((c) => <td key={c.by} role="cell" data-label={c.label} className="py-2 pr-3 tabular-nums text-gray-900 dark:text-gray-100">{c.value(m)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg min-w-0 bg-gray-50 px-2 py-1.5 sm:px-3 sm:py-2 dark:bg-gray-800/60">
      <p className="text-lg font-semibold text-gray-900 dark:text-gray-100 tabular-nums">{value}</p>
      <p className="text-[11px] text-gray-500 leading-tight">{label}</p>
    </div>
  );
}
