import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { AlertTriangle, BarChart3, Building2, Columns3, Trophy } from 'lucide-react';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { getAttentionItems } from '@/lib/mentorAttention';
import { hasSalesSurface, SALES_ATTENTION_REASONS } from '@/lib/salesSurface';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { resolvePipelineStages, stageLabel } from '@/lib/pipelineStages';
import { boardColumnPaint } from '@/lib/boardColumnTone';
import { formatDate } from '@/lib/relativeTime';
import { getServerDictionary } from '@/i18n/server';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { StageBadge } from '@/components/ui/StageBadge';
import { MentorAttentionQueue } from '@/components/MentorAttentionQueue';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { salesTargetApplies } from '@/lib/salesTargetRule';
import { loadSalesTargetView } from '@/lib/salesTarget';
import { SalesTargetCards } from '@/components/SalesTargetCards';
import { NewSalesLeadButton } from '@/components/sales/NewSalesLeadButton';
import { salesLeadCreateAvailable } from '@/lib/salesLeadCreate';
import { verticalFor } from '@/lib/verticalContext';
import { LeadPoolCard } from '@/components/sales/LeadPoolCard';
import { SalesTodayCard } from '@/components/SalesTodayCard';
import { AssignedToYouCard } from '@/components/sales/AssignedToYouCard';
import { OnboardingChecklist } from '@/components/OnboardingChecklist';
import { StatTiles } from '@/components/ui/StatTiles';
import { I18nScope } from '@/i18n/scope';
import { signInHere } from '@/lib/signInHere';

// The sales rep's dashboard (#2580): their own attention queue and their own
// records. Every read is the rep's rows only (`mentorId = self`) AND the rep's
// tenant (`withinTenant`, #2542) — a server component, so no API-route filter
// runs in between and both halves are written here by hand.

/** An open book is a few dozen records; the bound keeps a huge one cheap. The
 *  board lists everything. */
const RECORD_LIMIT = 100;

async function SalesDashboard() {
  const session = await getServerSession(authOptions);
  // The layout gates this, but a session can be revoked between the two.
  if (!session?.user?.id) redirect(await signInHere());
  // The second door, like the detail pages: Next renders a layout and its page
  // in parallel, so the layout's redirect is not what stops these queries.
  const capabilities = await shellCapabilities(session.user.orgId);
  if (!hasSalesSurface(session.user.role, capabilities)) notFound();

  const tenant = await tenantWhere(session);
  const own = withinTenant({ mentorId: session.user.id }, tenant);

  const { t, locale } = await getServerDictionary();
  const stages = await resolvePipelineStages(session.user.orgId, locale);
  // A won record stays ACTIVE (the customer still has a notice period),
  // so "open" is read off the stage, not the status — else a closed deal counts as open.
  const closedStages = stages.filter((st) => st.isTerminal || st.isOffPath).map((st) => st.key);

  const [records, openCount, accountCount, attention] = await Promise.all([
    prisma.mentorshipRelation.findMany({
      where: own,
      orderBy: { startDate: 'desc' },
      take: RECORD_LIMIT,
      select: {
        id: true,
        status: true,
        pipelineStatus: true,
        nextActionAt: true,
        nextActionNote: true,
        trialEndsAt: true,
        mentee: { select: { id: true, fullName: true } },
        company: { select: { id: true, name: true } },
      },
    }),
    prisma.mentorshipRelation.count({ where: withinTenant({ mentorId: session.user.id, status: 'ACTIVE' as const, pipelineStatus: { notIn: closedStages } }, tenant) }),
    prisma.company.count({ where: withinTenant({ mentorships: { some: own } }, tenant) }),
    getAttentionItems(session.user.id, {
      reasons: SALES_ATTENTION_REASONS,
      relationWhere: withinTenant({}, tenant),
      orgId: await settingsOrgOf(session),
    }),
  ]);
  const s = t.sales;
  // Won-deal target + team leaderboard: MARKETING only (salesTargetRule.ts).
  const targetView = salesTargetApplies(capabilities) ? await loadSalesTargetView(session, locale) : null;
  const stageKeys = stages.map((st) => st.key);
  const stagePaint = (key: string) => boardColumnPaint(key, stageKeys, stages.find((st) => st.key === key)?.color);
  // Open leads first, closed ones after them; within each the newest first, as queried.
  const isClosed = (r: { status: string; pipelineStatus: string }) => r.status !== 'ACTIVE' || closedStages.includes(r.pipelineStatus);
  const rows = [...records].sort((a, b) => Number(isClosed(a)) - Number(isClosed(b)));
  const date = (value: Date) => formatDate(value, locale, { timeZone: 'UTC' });
  const canCreateLead = await salesLeadCreateAvailable(session.user.orgId, capabilities);
  // The unassigned lead pool (src/lib/leadClaim.ts): marketing only.
  const showPool = (await verticalFor(session.user.orgId ?? '')) === 'MARKETING';

  return (
    <div data-testid="sales-dashboard">
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{s.dashboard.title}</h1>
          <p className="text-gray-500 mt-1">{s.dashboard.subtitle}</p>
        </div>
        {canCreateLead && <NewSalesLeadButton />}
      </div>

      {/* What came to the rep from someone else, until opened (#3874): first, above everything. */}
      <AssignedToYouCard viewerId={session.user.id} tenant={tenant} impersonating={!!session.user.impersonatorId} />

      {/* A rep's first day: three steps, gone once done or dismissed. An ADMIN has theirs on /admin. */}
      {session.user.role === 'MENTOR' && <OnboardingChecklist />}

      {/* The three numbers first, as on every other dashboard of the product; the lists they
          count follow. */}
      <StatTiles
        tiles={[
          { icon: Columns3, tone: 'blue', value: openCount, label: s.stats.open, href: '/sales/board', testId: 'sales-stat-open' },
          { icon: Building2, tone: 'green', value: accountCount, label: s.stats.accounts, href: '/sales/accounts', testId: 'sales-stat-accounts' },
          { icon: AlertTriangle, tone: 'amber', value: attention.items.length, label: s.stats.attention, testId: 'sales-stat-attention' },
        ]}
      />

      {/* What is due today, each line a link (#3778). */}
      <SalesTodayCard userId={session.user.id} orgId={session.user.orgId} />

      {showPool && <LeadPoolCard />}

      <MentorAttentionQueue items={attention.items} usage={attention.usage} t={t} locale={locale} hrefBase="/sales/leads" />

      {targetView && <SalesTargetCards view={targetView} t={t} viewerId={session.user.id} />}

      {/* The team page (#3779) and the sales report (#4273): one card each, the numbers live there. */}
      {targetView && (
        <div className="mb-8 grid grid-cols-1 gap-6 md:grid-cols-2">
          {[
            { href: '/sales/team', testId: 'sales-team-card', icon: Trophy, title: s.team.cardTitle, hint: s.team.cardHint },
            { href: '/sales/reports', testId: 'sales-reports-card', icon: BarChart3, title: s.reports.cardTitle, hint: s.reports.cardHint },
          ].map(({ href, testId, icon: Icon, title, hint }) => (
            <Card key={href}>
              <Link href={href} className="flex items-center gap-4" data-testid={testId}>
                <div className="w-12 h-12 shrink-0 bg-amber-100 rounded-xl flex items-center justify-center">
                  <Icon className="h-6 w-6 text-amber-600" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900">{title}</p>
                  <p className="text-sm text-gray-500">{hint}</p>
                </div>
              </Link>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>{s.records.title}</CardTitle>
            <Link href="/sales/leads" className="text-sm text-blue-600 hover:underline" data-testid="sales-records-all">{s.leads.toList}</Link>
          </div>
        </CardHeader>
        {records.length === 0 ? (
          <p className="text-sm text-gray-500" data-testid="sales-records-empty">{s.records.empty}</p>
        ) : (
          <div className="overflow-x-auto" tabIndex={0} aria-label={s.records.title} role="region">
            <table className="w-full text-left text-sm" data-testid="sales-records">
              <thead>
                <tr className="border-b border-gray-200 text-xs text-gray-500">
                  <th scope="col" className="py-2 pr-4 font-medium">{s.records.person}</th>
                  <th scope="col" className="py-2 pr-4 font-medium">{s.records.company}</th>
                  <th scope="col" className="py-2 pr-4 font-medium">{s.records.stage}</th>
                  <th scope="col" className="py-2 pr-4 font-medium">{s.records.nextAction}</th>
                  <th scope="col" className="py-2 font-medium">{s.records.trial}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-gray-100 align-top last:border-0" data-testid={`sales-record-${r.id}`}>
                    <td className="py-2 pr-4">
                      <Link href={`/sales/leads/${r.id}`} className="font-medium text-blue-600 hover:underline">
                        {r.mentee.fullName}
                      </Link>
                      {r.status !== 'ACTIVE' && (
                        <Badge variant="default" className="ml-2 text-xs">{s.lead.statusCompleted}</Badge>
                      )}
                    </td>
                    <td className="py-2 pr-4">
                      {r.company ? (
                        <Link href={`/sales/accounts/${r.company.id}`} className="text-gray-700 hover:underline">
                          {r.company.name}
                        </Link>
                      ) : (
                        s.records.none
                      )}
                    </td>
                    <td className="py-2 pr-4">
                      <StageBadge label={stageLabel(stages, r.pipelineStatus, locale)} paint={stagePaint(r.pipelineStatus)} />
                    </td>
                    <td className="py-2 pr-4">
                      {r.nextActionAt || r.nextActionNote ? (
                        <>
                          {r.nextActionAt && <span className="whitespace-nowrap">{date(r.nextActionAt)}</span>}
                          {r.nextActionNote && <p className="text-xs text-gray-600">{r.nextActionNote}</p>}
                        </>
                      ) : (
                        s.records.none
                      )}
                    </td>
                    <td className="py-2 whitespace-nowrap">{r.trialEndsAt ? date(r.trialEndsAt) : s.records.none}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {records.length === RECORD_LIMIT && (
              <p className="pt-3 text-xs text-gray-500">{s.records.more.replace('{n}', String(RECORD_LIMIT))}</p>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

// The home screen's own dictionary namespaces (#4445): the sales layout ships
// only its chrome, and this page has no directory of its own to put a layout in.
export default function ScopedSalesDashboard() {
  return (
    <I18nScope scope="sales/index">
      <SalesDashboard />
    </I18nScope>
  );
}
