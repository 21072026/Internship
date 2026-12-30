import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { ArrowDown, ArrowUp, Columns3, SearchX, UserPlus } from 'lucide-react';
import type { Prisma } from '@prisma/client';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { hasSalesSurface, salesLeadHref } from '@/lib/salesSurface';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { isSalesDispatcher } from '@/lib/salesDispatcher';
import { salesTeamDetailAllowed, salesTeamReadAllowed } from '@/lib/salesBook';
import { salesLeadCreateAvailable } from '@/lib/salesLeadCreate';
import { resolvePipelineStages, stageLabel } from '@/lib/pipelineStages';
import { boardColumnPaint } from '@/lib/boardColumnTone';
import { formatDate } from '@/lib/relativeTime';
import { formatMinorAmount } from '@/lib/money';
import {
  LEAD_PAGE_SIZE,
  LEAD_QUIET_DAYS,
  LEAD_VIEWS,
  leadListHasSortValue,
  leadListHref,
  leadListOrderBy,
  leadListWhere,
  parseLeadListState,
  splitPage,
  type LeadSort,
} from '@/lib/salesLeadListRule';
import { contactSinceWhere, getLastContacts } from '@/lib/lastContact';
import { listSalesTeam } from '@/lib/leadHandoff';
import { getServerDictionary } from '@/i18n/server';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { StageBadge } from '@/components/ui/StageBadge';
import { LeadBulk, LeadSelectAll, LeadSelectBox } from '@/components/sales/LeadBulk';
import { RememberLeadTrail } from '@/components/sales/LeadTrail';
import { LeadSavedViews } from '@/components/sales/LeadSavedViews';
import { NewSalesLeadButton } from '@/components/sales/NewSalesLeadButton';
import { SalesLeadSearchField } from '@/components/sales/SalesLeadSearchField';
import { signInHere } from '@/lib/signInHere';

// The lead list (#4153): the table next to the board. The whole state lives in
// the URL (src/lib/salesLeadListRule.ts), so a view can be bookmarked and the
// back button returns to it. "Mine" is `mentorId = self` like every /sales list;
// "Team" follows the board's team read, and a colleague's follow-up and value
// are shown (or filtered and sorted by) only where the lead page shows them too.
const SELECT = {
  id: true,
  mentorId: true,
  menteeId: true,
  status: true,
  pipelineStatus: true,
  startDate: true,
  nextActionAt: true,
  nextActionNote: true,
  mentor: { select: { fullName: true } },
  mentee: { select: { fullName: true } },
  company: { select: { id: true, name: true } },
  value: { select: { valueMinor: true, currency: true } },
} satisfies Prisma.MentorshipRelationSelect;

export default async function SalesLeadsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect(await signInHere());
  const capabilities = await shellCapabilities(session.user.orgId);
  if (!hasSalesSurface(session.user.role, capabilities)) notFound();

  const { t, locale } = await getServerDictionary();
  const s = t.sales.leads;
  const [tenant, stages, dispatcher, teamRead, detailShared, canCreateLead, params] = await Promise.all([
    tenantWhere(session),
    resolvePipelineStages(session.user.orgId, locale),
    isSalesDispatcher(session.user.id),
    salesTeamReadAllowed(session),
    salesTeamDetailAllowed(session),
    salesLeadCreateAvailable(session.user.orgId, capabilities),
    searchParams,
  ]);
  const stageKeys = stages.map((st) => st.key);
  const closedStages = stages.filter((st) => st.isTerminal || st.isOffPath).map((st) => st.key);
  const teamDetail = session.user.role === 'ADMIN' || dispatcher || detailShared;
  const state = parseLeadListState(params, stageKeys, { team: teamRead || dispatcher, teamDetail });

  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const mine: Prisma.MentorshipRelationWhereInput = state.team ? {} : { mentorId: session.user.id };
  const quietSince = new Date(now.getTime() - LEAD_QUIET_DAYS * 24 * 60 * 60 * 1000);
  const listWhere = leadListWhere(state, closedStages, today, {
    quietSince,
    contactSince: state.view === 'quiet' ? await contactSinceWhere(quietSince) : {},
    contactReadable: state.team && !teamDetail ? { mentorId: session.user.id } : {},
  });
  const filter = (extra: Record<string, unknown> = {}) =>
    ({ AND: [mine, listWhere, extra] }) as Prisma.MentorshipRelationWhereInput;
  const orderBy = leadListOrderBy(state) as Prisma.MentorshipRelationOrderByWithRelationInput[];
  const halves = leadListHasSortValue(state.sort);
  const [total, presentCount] = await Promise.all([
    prisma.mentorshipRelation.count({ where: withinTenant(filter(), tenant) }),
    halves ? prisma.mentorshipRelation.count({ where: withinTenant(filter(halves.present), tenant) }) : null,
  ]);
  const pages = Math.max(1, Math.ceil(total / LEAD_PAGE_SIZE));
  const page = Math.min(state.page, pages);
  const slice = splitPage(page, presentCount ?? total);
  const [first, rest] = await Promise.all([
    prisma.mentorshipRelation.findMany({ where: withinTenant(filter(halves?.present), tenant), orderBy, ...slice.present, select: SELECT }),
    halves && slice.missing.take > 0
      ? prisma.mentorshipRelation.findMany({ where: withinTenant(filter(halves.missing), tenant), orderBy: [{ startDate: 'desc' }, { id: 'asc' }], ...slice.missing, select: SELECT })
      : [],
  ]);
  const rows = [...first, ...rest];
  // "No lead at all" and "none in this view" are two answers with two next steps.
  const hasAnyLead = total > 0 || (await prisma.mentorshipRelation.findFirst({ where: withinTenant({ AND: [mine] }, tenant), select: { id: true } })) !== null;
  const narrowed = !!(state.q || state.stage || state.owner || state.view !== 'open');
  const [lastContacts, sellers] = await Promise.all([
    getLastContacts(rows),
    state.team && session.user.orgId ? listSalesTeam(session.user.orgId, session.user.id) : [],
  ]);

  // Whose records the selection bar may act on; the route asks the same rule per lead.
  const writable = rows
    .filter((r) => r.status === 'ACTIVE' && (r.mentorId === session.user.id || session.user.role === 'ADMIN' || dispatcher))
    .map((r) => ({ id: r.id, name: r.mentee.fullName }));

  const canSort = (key: LeadSort) => !state.team || teamDetail || (key !== 'next' && key !== 'value');
  const header = (key: LeadSort, label: string, className = '') => {
    const active = state.sort === key;
    // The date and value columns read best latest-first / largest-first.
    const desc = active ? !state.desc : key === 'value';
    const Arrow = state.desc ? ArrowDown : ArrowUp;
    return (
      <th scope="col" aria-sort={active && key !== 'newest' ? (state.desc ? 'descending' : 'ascending') : undefined} className={`py-2 pr-4 font-medium ${className}`}>
        {canSort(key) ? (
          <Link href={leadListHref(state, { sort: key, desc })} data-testid={`sales-leads-sort-${key}`} className="inline-flex items-center gap-1 hover:text-gray-900 hover:underline dark:hover:text-gray-100">
            {label}
            {active && key !== 'newest' && <Arrow className="h-3 w-3" aria-hidden="true" />}
          </Link>
        ) : (
          label
        )}
      </th>
    );
  };
  const chip = (href: string, active: boolean, label: string, testId: string) => (
    <Link
      key={testId}
      href={href}
      aria-current={active ? 'page' : undefined}
      data-testid={testId}
      className={`inline-flex min-h-9 items-center rounded-lg px-3 text-sm font-medium ${
        active ? 'bg-blue-600 text-white' : 'border border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
      }`}
    >
      {label}
    </Link>
  );
  const views = LEAD_VIEWS.filter((v) => !state.team || teamDetail || (v !== 'overdue' && v !== 'noNextStep'));

  return (
    <div data-testid="sales-leads">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{s.title}</h1>
          <p className="mt-1 text-gray-500">{s.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/sales/board" className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50">
            <Columns3 className="h-4 w-4" aria-hidden="true" />
            {s.toBoard}
          </Link>
          {canCreateLead && <NewSalesLeadButton />}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {(teamRead || dispatcher) && (
          <nav aria-label={t.sales.view.label} className="mr-2 flex gap-2">
            {chip(leadListHref(state, { team: false }), !state.team, t.sales.view.mine, 'sales-leads-scope-mine')}
            {chip(leadListHref(state, { team: true }), state.team, t.sales.view.team, 'sales-leads-scope-team')}
          </nav>
        )}
        <nav aria-label={s.viewsLabel} className="flex flex-wrap gap-2">
          {views.map((v) => chip(leadListHref(state, { view: v }), state.view === v, s.views[v].replace('{days}', String(LEAD_QUIET_DAYS)), `sales-leads-view-${v}`))}
        </nav>
      </div>

      {/* A plain GET form: it works before hydration and keeps the state in the URL. */}
      <form action="/sales/leads" method="get" role="search" className="mb-4 flex flex-wrap items-center gap-2" key={leadListHref(state)}>
        {state.team && <input type="hidden" name="scope" value="team" />}
        {state.view !== 'open' && <input type="hidden" name="view" value={state.view} />}
        {state.sort !== 'newest' && <input type="hidden" name="sort" value={state.sort} />}
        {state.desc && <input type="hidden" name="dir" value="desc" />}
        <SalesLeadSearchField defaultValue={state.q} label={s.search} total={total} filtered={state.q !== '' || state.stage !== '' || state.owner !== '' || state.view !== 'open'} />
        <select
          name="stage"
          defaultValue={state.stage}
          aria-label={s.stageFilter}
          data-testid="sales-leads-stage"
          className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
        >
          <option value="">{s.allStages}</option>
          {stages.map((st) => (
            <option key={st.key} value={st.key}>{stageLabel(stages, st.key, locale)}</option>
          ))}
        </select>
        {sellers.length > 0 && (
          <select
            name="owner"
            defaultValue={state.owner}
            aria-label={s.columns.owner}
            data-testid="sales-leads-owner"
            className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
          >
            <option value="">{s.allOwners}</option>
            {sellers.map((p) => (
              <option key={p.id} value={p.id}>{p.fullName}</option>
            ))}
          </select>
        )}
        <button type="submit" data-testid="sales-leads-apply" className="min-h-11 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700">
          {s.apply}
        </button>
        {(state.q || state.stage || state.owner) && (
          <Link href={leadListHref(state, { q: '', stage: '', owner: '' })} data-testid="sales-leads-clear" className="text-sm text-blue-600 hover:underline">
            {s.clear}
          </Link>
        )}
      </form>

      <LeadSavedViews href={leadListHref(state)} />

      <Card>
        <p className="mb-3 text-sm text-gray-500" data-testid="sales-leads-count">{s.count.replace('{n}', String(total))}</p>
        {rows.length === 0 ? (
          <div data-testid="sales-leads-empty">
            {hasAnyLead ? (
              <EmptyState
                testId="no-matches"
                size="sm"
                icon={SearchX}
                title={s.empty}
                action={narrowed ? { label: s.clear, href: leadListHref(state, { q: '', stage: '', owner: '', view: 'open' }) } : undefined}
              />
            ) : (
              <EmptyState
                testId="sales-leads"
                icon={UserPlus}
                title={s.firstTitle}
                body={s.firstBody}
                action={canCreateLead ? { label: t.sales.newLead.button, href: '/sales/leads?new=lead' } : undefined}
              />
            )}
          </div>
        ) : (
          <LeadBulk key={leadListHref(state, { page })} leads={writable}>
          <RememberLeadTrail userId={session.user.id} href={leadListHref(state, { page })} ids={rows.map((r) => r.id)} />
          <div className="overflow-x-auto" tabIndex={0} aria-label={s.title} role="region">
            <table className="w-full text-left text-sm" data-testid="sales-leads-table">
              <thead>
                <tr className="border-b border-gray-200 text-xs text-gray-500">
                  {writable.length > 0 && <th scope="col" className="w-8 py-2 pr-3"><LeadSelectAll /></th>}
                  {header('name', s.columns.lead)}
                  {header('company', s.columns.account, 'hidden sm:table-cell')}
                  <th scope="col" className="py-2 pr-4 font-medium">{s.columns.stage}</th>
                  {header('next', s.columns.next)}
                  <th scope="col" className="hidden py-2 pr-4 font-medium lg:table-cell">{s.columns.lastContact}</th>
                  {header('value', s.columns.value, 'hidden md:table-cell')}
                  {state.team && <th scope="col" className="hidden py-2 pr-4 font-medium md:table-cell">{s.columns.owner}</th>}
                  {header('newest', s.columns.created, 'hidden lg:table-cell')}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const readable = r.mentorId === session.user.id || teamDetail;
                  const isOpen = r.status === 'ACTIVE' && !closedStages.includes(r.pipelineStatus);
                  const late = isOpen && !!r.nextActionAt && r.nextActionAt < today;
                  return (
                    <tr key={r.id} className="border-b border-gray-100 align-top last:border-0 hover:bg-gray-50" data-testid={`sales-leads-row-${r.id}`}>
                      {writable.length > 0 && <td className="py-2.5 pr-3"><LeadSelectBox id={r.id} /></td>}
                      <td className="py-2.5 pr-4">
                        <Link href={salesLeadHref(r.id)} className="font-medium text-blue-600 hover:underline">{r.mentee.fullName}</Link>
                        {r.company && <span className="block text-xs text-gray-500 sm:hidden">{r.company.name}</span>}
                        {state.team && <span className="block text-xs text-gray-500 md:hidden">{r.mentor.fullName}</span>}
                      </td>
                      <td className="hidden py-2.5 pr-4 text-gray-700 sm:table-cell">
                        {r.company ? <Link href={`/sales/accounts/${r.company.id}`} className="hover:underline">{r.company.name}</Link> : '—'}
                      </td>
                      <td className="py-2.5 pr-4">
                        <StageBadge
                          label={stageLabel(stages, r.pipelineStatus, locale)}
                          paint={boardColumnPaint(r.pipelineStatus, stageKeys, stages.find((st) => st.key === r.pipelineStatus)?.color)}
                        />
                      </td>
                      <td className="py-2.5 pr-4">
                        {readable && r.nextActionAt ? (
                          <span className={`whitespace-nowrap ${late ? 'font-medium text-red-600 dark:text-red-400' : 'text-gray-700'}`}>
                            {formatDate(r.nextActionAt, locale, { timeZone: 'UTC' })}
                            {late && <span className="block text-xs">{s.overdue}</span>}
                          </span>
                        ) : (
                          '—'
                        )}
                        {readable && r.nextActionNote && <p className="hidden max-w-xs truncate text-xs text-gray-600 sm:block">{r.nextActionNote}</p>}
                      </td>
                      <td className="hidden whitespace-nowrap py-2.5 pr-4 text-gray-700 lg:table-cell" data-testid={`sales-leads-contact-${r.id}`}>
                        {lastContacts.has(r.id) ? <RelativeTime date={lastContacts.get(r.id)!.at} /> : <span className="text-gray-500">{s.neverContacted}</span>}
                      </td>
                      <td className="hidden whitespace-nowrap py-2.5 pr-4 text-gray-700 md:table-cell">
                        {readable && r.value ? formatMinorAmount(r.value.valueMinor, r.value.currency, locale) : '—'}
                      </td>
                      {state.team && <td className="hidden py-2.5 pr-4 text-gray-700 md:table-cell">{r.mentor.fullName}</td>}
                      <td className="hidden whitespace-nowrap py-2.5 text-gray-500 lg:table-cell">{formatDate(r.startDate, locale, { timeZone: 'UTC' })}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </LeadBulk>
        )}
        {pages > 1 && (
          <nav aria-label={s.paging} className="mt-4 flex items-center justify-between text-sm" data-testid="sales-leads-paging">
            {page > 1 ? <Link rel="prev" href={leadListHref(state, { page: page - 1 })} className="text-blue-600 hover:underline">{s.previous}</Link> : <span />}
            <span className="text-gray-500">{s.pageOf.replace('{page}', String(page)).replace('{pages}', String(pages))}</span>
            {page < pages ? <Link rel="next" href={leadListHref(state, { page: page + 1 })} data-testid="sales-leads-next" className="text-blue-600 hover:underline">{s.next}</Link> : <span />}
          </nav>
        )}
      </Card>
    </div>
  );
}
