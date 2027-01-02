import { NextResponse } from 'next/server';
import { entitled } from '@/lib/entitlements';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { buildAcceptanceReport } from '@/lib/contributorTermsReport';
import { laterContact } from '@/lib/accountNoteRule';
import { accountContactDates } from '@/lib/accountNotes';
import { getLastContacts, lastContactByCompany } from '@/lib/lastContact';
import { inquiryListWhere } from '@/lib/inquiryList';
import { agreementsSheet, inquiriesSheet, mentorsSheet, mentorshipsSheet, projectsSheet, usersSheet, type MentorExportRow, type MentorshipExportRow, type ProjectExportRow, type UserExportRow } from '@/lib/reports/adminListSheets';
import { MENTOR_SHOW, MENTOR_SORTS, mentorsListed } from '@/lib/mentorListRule';
import { PROJECT_FILTERS, projectsFound, projectsWithin } from '@/lib/projectListRule';
import { knownValue } from '@/lib/listUrlState';
import { GET as usersGET } from '@/app/api/users/route';
import { matchesSearch } from '@/lib/searchText';
import { resolveOrgId } from '@/lib/orgScope';
import { acceptanceReport } from '@/lib/mentoringAgreement';
import { GET as mentorshipsGET } from '@/app/api/mentorship/route';
import { GET as candidatesGET } from '@/app/api/candidates/route';
import { GET as formAnswersGET } from '@/app/api/admin/forms/[id]/answers/route';
import { GET as groupSessionGET } from '@/app/api/events/[id]/route';
import { attendanceSheet, type AttendanceExport } from '@/lib/reports/attendanceSheet';
import { formAnswersSheet, peopleAnswering } from '@/lib/reports/formAnswersSheet';
import type { AnswersOverview } from '@/lib/forms/answersOverview';
import { GET as projectsGET } from '@/app/api/projects/route';
import { GET as offersGET } from '@/app/api/offers/route';
import { GET as requisitionsGET } from '@/app/api/requisitions/route';
import { GET as companiesGET } from '@/app/api/companies/route';
import { prisma } from '@/lib/prisma';
import { verticalHasCapability } from '@/lib/verticals';
import { verticalFor } from '@/lib/verticalContext';
import { GET as analyticsGET } from '@/app/api/admin/analytics/route';
import { GET as agingGET } from '@/app/api/admin/analytics/aging/route';
import { GET as funnelGET } from '@/app/api/admin/analytics/funnel/route';
import { GET as dealValueGET } from '@/app/api/admin/analytics/deal-value/route';
import { GET as skillsGapGET } from '@/app/api/admin/analytics/skills-gap/route';
import { getServerDictionary } from '@/i18n/server';
import { resolvePipelineStages, stageLabel } from '@/lib/pipelineStages';
import { candidatesSheet } from '@/lib/reports/candidatesSheet';
import { withAttributeColumns } from '@/lib/recordAttributes';
import { accountsSheet, companiesSheet } from '@/lib/reports/companySheets';
import { analyticsWorkbook, fullAnalyticsWorkbook, skillsGapSheet } from '@/lib/reports/workbooks';
import { toCsv } from '@/lib/reports/render';
import { relationProgramWhere, resolveProgramFilter } from '@/lib/programFilter';
import { loadSurveyOverview } from '@/lib/surveyOverview';
import { defaultOutcomePeriod, loadOutcomeReport } from '@/lib/outcomesData';
import { loadProgramScorecard } from '@/lib/programScorecardData';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { loadPlacements, placementFiltersFrom } from '@/lib/placementQuery';
import { placementsSheet } from '@/lib/placementSheet';
import { offersSheet, requisitionsSheet, type OfferExportRow, type RequisitionExportRow } from '@/lib/hiringSheets';
import { AFFILIATE_ADMIN_EXPORTS, affiliateAdminCsv } from '@/lib/affiliateAdminExport';

// GET /api/admin/export/[dataset] — the ONE door every admin export goes
// through (#1740), gated by the org's REPORT_EXPORT entitlement (its plan or a
// grant; orgs that existed when the gate went live were grandfathered by
// prisma/backfill-report-export-grandfather.mjs, so nobody lost the export
// they had).
//
// Exports used to be built entirely in the browser from data the page already
// held, so there was nothing on the server to gate. This route now returns
// finished SHEETS — columns and rows, labels already in the caller's locale —
// built by src/lib/reports/workbooks.ts (#1903), whose named-report sheets
// come from the report registry and carry its privacy floor. The page only
// hands them to src/lib/excel.ts, which keeps SheetJS code-split. The
// candidate list also comes as a file (`?format=csv`), so no page assembles
// CSV by hand any more.
//
// Each dataset is the response of the endpoint the screen already reads,
// called in-process — so tenant scoping, the `mentorship` capability gate and
// the ADVANCED_ANALYTICS gate on the premium analytics stay exactly where they
// are, and an export can never show more than the screen it came from.
//
// What the gate does NOT do: the numbers on the analytics screen, and the
// paged candidate list, stay free to view. REPORT_EXPORT sells the file — the
// whole filtered set in one workbook — not the right to read one's own data.

const DATASETS = ['candidates', 'analytics', 'analytics-full', 'contributor-terms', 'skills-gap', 'placements', 'requisitions', 'offers', 'companies', 'mentorships', 'company-inquiries', 'mentors', 'users', 'agreements', 'projects', 'form-answers', 'group-session', ...AFFILIATE_ADMIN_EXPORTS] as const;
type Dataset = (typeof DATASETS)[number];

/** Call another route handler in-process with the caller's query string. */
async function internal(handler: (req: Request) => Promise<Response>, request: Request, path: string, extra: Record<string, string> = {}) {
  const url = new URL(request.url);
  const target = new URL(path, url.origin);
  url.searchParams.forEach((value, key) => target.searchParams.set(key, value));
  for (const [key, value] of Object.entries(extra)) target.searchParams.set(key, value);
  const res = await handler(new Request(target, { headers: request.headers }));
  return { ok: res.ok, status: res.status, body: res.ok ? await res.json() : null };
}

/** Every page of a paged list, with the caller's filters and order. */
async function everyPage<T>(handler: (req: Request) => Promise<Response>, request: Request, path: string, key: string): Promise<{ ok: true; rows: T[] } | { ok: false; status: number }> {
  const rows: T[] = [];
  for (let page = 1; ; page++) {
    const res = await internal(handler, request, path, { page: String(page), pageSize: '100', perPage: '100' });
    if (!res.ok) return { ok: false, status: res.status };
    const got = (res.body[key] ?? []) as T[];
    rows.push(...got);
    if (got.length === 0 || rows.length >= res.body.total) return { ok: true, rows };
  }
}

const csvFile = (dataset: string, csv: string) =>
  new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${dataset}-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });

export async function GET(request: Request, { params }: { params: Promise<{ dataset: string }> }) {
  const gate = await requirePermission('audit.export', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const { dataset } = await params;
  if (!(DATASETS as readonly string[]).includes(dataset)) return NextResponse.json({ error: 'Unknown dataset' }, { status: 404 });
  if (!(await entitled(await settingsOrgOf(session), 'REPORT_EXPORT'))) {
    return NextResponse.json({ error: 'feature_locked', code: 'feature_locked', feature: 'REPORT_EXPORT' }, { status: 403 });
  }

  const orgId = await settingsOrgOf(session);
  // The full report is the premium tier's workbook: its cohort and source
  // sheets are ADVANCED_ANALYTICS reports, so the file is refused as a whole
  // rather than silently handed out without them.
  if (dataset === 'analytics-full' && !(await entitled(orgId, 'ADVANCED_ANALYTICS'))) {
    return NextResponse.json({ error: 'feature_locked', code: 'feature_locked', feature: 'ADVANCED_ANALYTICS' }, { status: 403 });
  }
  const { t, locale } = await getServerDictionary();

  return withTenantScope(session, async () => {
    const stages = await resolvePipelineStages(orgId, locale);
    const label = (key: string) => stageLabel(stages, key, locale);
    switch (dataset as Dataset) {
      case 'candidates': {
        // Every matching candidate, every page — the screen's filters, with all=1.
        const res = await internal(candidatesGET, request, '/api/candidates', { all: '1' });
        if (!res.ok) return NextResponse.json({ error: 'Export failed' }, { status: res.status });
        const programme = verticalHasCapability(await verticalFor(orgId ?? ''), 'mentorship');
        // The estimate is not part of the list's answer, so the file reads it itself.
        const values = programme ? [] : await prisma.relationValue.findMany({
          where: withinTenant({ relation: { status: 'ACTIVE' as const } }, await tenantWhere(session)),
          select: { relationId: true, valueMinor: true, currency: true },
        });
        const candidates = res.body.candidates ?? [];
        const sheet = await withAttributeColumns(
          candidatesSheet(candidates, label, t.fileText, programme, new Map(values.map((v) => [v.relationId, v]))),
          orgId, 'USER', candidates.map((c: { id: string }) => c.id), locale,
        );
        if (new URL(request.url).searchParams.get('format') === 'csv') {
          return csvFile(dataset, toCsv(sheet, locale));
        }
        return NextResponse.json({ sheets: [sheet] });
      }
      case 'companies': {
        // The list the screen shows — its filters and its order, every page —
        // and then the columns the list itself does not carry.
        const res = await internal(companiesGET, request, '/api/companies', { all: '1' });
        if (!res.ok) return NextResponse.json({ error: 'Export failed' }, { status: res.status });
        const ids = ((res.body.companies ?? []) as { id: string }[]).map((c) => c.id);
        const tenant = await tenantWhere(session);
        const rows = await prisma.company.findMany({
          where: withinTenant({ id: { in: ids } }, tenant),
          select: {
            id: true, name: true, vatId: true, country: true, industry: true, size: true, address: true,
            contactName: true, contactEmail: true, contactPhone: true, externalId: true,
            tags: { select: { tag: { select: { name: true } } }, orderBy: { tag: { name: 'asc' } } },
            channels: { where: { status: 'USING' }, select: { channel: true }, orderBy: { channel: 'asc' } },
            // The live record, else the newest one: ACTIVE sorts before COMPLETED.
            mentorships: {
              orderBy: [{ status: 'asc' }, { startDate: 'desc' }],
              take: 1,
              select: {
                pipelineStatus: true, startDate: true,
                value: { select: { valueMinor: true, currency: true } },
                trialStartedAt: true, trialEndsAt: true, contractEndsAt: true, nextActionAt: true, nextActionNote: true,
                mentor: { select: { email: true } },
                mentee: { select: { city: true, preferredLanguage: true, referralSource: true } },
              },
            },
          },
        });
        const contactAt = await lastContactByCompany(await prisma.mentorshipRelation.findMany({
          where: withinTenant({ companyId: { in: ids } }, tenant),
          select: { id: true, menteeId: true, companyId: true },
        }));
        const notedAt = await accountContactDates(session, ids);
        const byId = new Map(rows.map((r) => [r.id, { ...r, lastContactAt: laterContact(contactAt.get(r.id), notedAt.get(r.id)) }]));
        const ordered = ids.flatMap((id) => byId.get(id) ?? []);
        const marketing = !!orgId && (await verticalFor(orgId)) === 'MARKETING';
        const sheet = marketing
          ? accountsSheet(ordered, t.companiesPage.exportSheet, { ...t.importFile.accountFields, lastContactAt: t.fileText.person.lastContact, tags: t.fileText.person.tags }, label)
          : companiesSheet(ordered, t.companiesPage.exportSheet, { ...t.importFile.accountFields, ...t.companiesPage.exportColumns, lastContactAt: t.fileText.person.lastContact, tags: t.fileText.person.tags });
        return NextResponse.json({ sheets: [await withAttributeColumns(sheet, orgId, 'COMPANY', ordered.map((c) => c.id), locale)] });
      }
      case 'skills-gap': {
        // The report route itself, every row (#1823): its ADMIN, `mentorship`
        // and ADVANCED_ANALYTICS gates answer for the file too.
        const res = await internal(skillsGapGET, request, '/api/admin/analytics/skills-gap', { all: '1' });
        if (!res.ok) return NextResponse.json({ error: 'Export failed' }, { status: res.status });
        return NextResponse.json({ sheets: [skillsGapSheet(res.body.rows ?? [], t.skillsGap)] });
      }
      case 'placements': {
        // The ledger screen's own query and filters (#1765), so the file holds
        // exactly the rows the screen lists.
        const blocked = await requireCapability(orgId, 'placements');
        if (blocked) return blocked;
        const rows = await loadPlacements(orgId, placementFiltersFrom(new URL(request.url).searchParams));
        return csvFile(dataset, toCsv(placementsSheet(rows, t.placements), locale));
      }
      case 'requisitions': {
        const blocked = await requireCapability(orgId, 'placements');
        if (blocked) return blocked;
        const list = await everyPage<RequisitionExportRow>(requisitionsGET, request, '/api/requisitions', 'requisitions');
        if (!list.ok) return NextResponse.json({ error: 'Export failed' }, { status: list.status });
        return csvFile(dataset, toCsv(requisitionsSheet(list.rows, t.requisitions), locale));
      }
      case 'offers': {
        const blocked = await requireCapability(orgId, 'placements');
        if (blocked) return blocked;
        const list = await everyPage<OfferExportRow>(offersGET, request, '/api/offers', 'offers');
        if (!list.ok) return NextResponse.json({ error: 'Export failed' }, { status: list.status });
        const dict = { title: t.offersAdmin.title, requisition: t.placements.columns.requisition, columns: t.offersAdmin.columns, statuses: t.offers.status, declineReasons: t.offerDeclineReasons };
        return csvFile(dataset, toCsv(offersSheet(list.rows, dict), locale));
      }
      case 'mentorships': {
        const blocked = await requireCapability(orgId, 'mentorship');
        if (blocked) return blocked;
        const list = await everyPage<MentorshipExportRow>(mentorshipsGET, request, '/api/mentorship', 'relations');
        if (!list.ok) return NextResponse.json({ error: 'Export failed' }, { status: list.status });
        const tenant = await tenantWhere(session);
        const [contacts, programs] = await Promise.all([
          getLastContacts(list.rows),
          prisma.cohort.findMany({
            where: withinTenant({ id: { in: [...new Set(list.rows.flatMap((r) => r.cohortId ?? []))] } }, tenant),
            select: { id: true, name: true },
          }),
        ]);
        const sheet = mentorshipsSheet(list.rows, {
          lastContact: new Map([...contacts].map(([id, c]) => [id, c.at])),
          programs: new Map(programs.map((c) => [c.id, c.name])),
          stage: label,
        }, t);
        return csvFile(dataset, toCsv(sheet, locale));
      }
      case 'agreements': {
        const blocked = await requireCapability(orgId, 'mentorship');
        if (blocked) return blocked;
        // The running pairs and the version in force, as the page shows them.
        const report = await acceptanceReport(resolveOrgId(session));
        const asked = new URL(request.url).searchParams;
        const incomplete = asked.get('show') === 'incomplete';
        const rows = report.relations.filter((r) => (!incomplete || !r.bothAccepted) && matchesSearch(asked.get('search') ?? '', [r.menteeName, r.mentorName]));
        return csvFile(dataset, toCsv(agreementsSheet(rows, report.version, t), locale));
      }
      case 'projects': {
        const blocked = await requireCapability(orgId, 'projects');
        if (blocked) return blocked;
        const res = await internal(projectsGET, request, '/api/projects');
        if (!res.ok) return NextResponse.json({ error: 'Export failed' }, { status: res.status });
        const asked = new URL(request.url).searchParams;
        const found = projectsFound((res.body.projects ?? []) as ProjectExportRow[], asked.get('search') ?? '');
        return csvFile(dataset, toCsv(projectsSheet(projectsWithin(found, knownValue(asked.get('status') ?? '', PROJECT_FILTERS, '')), t), locale));
      }
      case 'form-answers': {
        // The screen's own route: its permission, tenant and capability checks are the file's too.
        const asked = new URL(request.url).searchParams;
        const res = await formAnswersGET(request, { params: Promise.resolve({ id: asked.get('form') ?? '' }) });
        if (!res.ok) return NextResponse.json({ error: 'Export failed' }, { status: res.status });
        const overview = (await res.json()) as AnswersOverview;
        const people = peopleAnswering(overview.people, { answer: asked.get('answer') ?? '', search: asked.get('search') ?? '' });
        return csvFile(dataset, toCsv(formAnswersSheet(overview, people, t, locale), locale));
      }
      case 'group-session': {
        // The session's own route decides who may read its participants.
        const res = await groupSessionGET(request, { params: Promise.resolve({ id: new URL(request.url).searchParams.get('event') ?? '' }) });
        if (!res.ok) return NextResponse.json({ error: 'Export failed' }, { status: res.status });
        const session = (await res.json()) as Partial<AttendanceExport> & Pick<AttendanceExport, 'event'>;
        if (!session.participants) return NextResponse.json({ error: 'Not found' }, { status: 404 });
        return csvFile(dataset, toCsv(attendanceSheet({ event: session.event, participants: session.participants }, t, locale), locale));
      }
      case 'mentors': {
        const blocked = await requireCapability(orgId, 'mentorship');
        if (blocked) return blocked;
        // The screen filters the whole list itself, so the file does it by the same rule.
        const res = await internal(usersGET, request, '/api/users', { role: 'MENTOR' });
        if (!res.ok) return NextResponse.json({ error: 'Export failed' }, { status: res.status });
        const asked = new URL(request.url).searchParams;
        const listed = mentorsListed((res.body.users ?? []) as MentorExportRow[], {
          q: asked.get('q') ?? '',
          show: knownValue(asked.get('show') ?? '', MENTOR_SHOW, ''),
          sort: knownValue(asked.get('order') ?? '', MENTOR_SORTS, 'newest'),
          active: asked.get('archived') !== '1',
          attr: asked.get('attr') ?? '',
          tag: asked.get('tag') ?? '',
        }, locale);
        return csvFile(dataset, toCsv(await withAttributeColumns(mentorsSheet(listed, t), orgId, 'USER', listed.map((m) => m.id), locale), locale));
      }
      case 'users': {
        const list = await everyPage<UserExportRow>(usersGET, request, '/api/users?view=directory', 'users');
        if (!list.ok) return NextResponse.json({ error: 'Export failed' }, { status: list.status });
        const dates = await prisma.user.findMany({
          where: withinTenant({ id: { in: list.rows.map((r) => r.id) } }, await tenantWhere(session)),
          select: { id: true, createdAt: true, lastLoginAt: true },
        });
        return csvFile(dataset, toCsv(usersSheet(list.rows, new Map(dates.map((d) => [d.id, d])), t), locale));
      }
      case 'company-inquiries': {
        // The list's own permission and filters; the list stops at a number of rows, the file does not.
        const reader = await requirePermission('company.read', { request });
        if ('error' in reader) return reader.error;
        const rows = await prisma.companyInquiry.findMany({
          where: withinTenant(inquiryListWhere(new URL(request.url).searchParams), await tenantWhere(session)),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: {
            companyName: true, contactName: true, email: true, phone: true, openRoles: true, marketplaces: true, message: true,
            locale: true, status: true, createdAt: true, handledAt: true, utmSource: true, utmCampaign: true, referrer: true, entryPath: true,
            handledBy: { select: { fullName: true } },
            convertedCompany: { select: { name: true } },
          },
        });
        const marketing = !!orgId && (await verticalFor(orgId)) === 'MARKETING';
        return csvFile(dataset, toCsv(inquiriesSheet(rows, t, marketing), locale));
      }
      case 'affiliate-commissions':
      case 'affiliate-payments':
      case 'affiliate-payouts': {
        // The affiliate lists with their own filters and order (#4363): the screens'
        // `affiliate.read` and capability gate hold for the file too.
        const reader = await requirePermission('affiliate.read', { request });
        if ('error' in reader) return reader.error;
        const blocked = await requireCapability(orgId, 'affiliate');
        if (blocked) return blocked;
        const file = await affiliateAdminCsv(dataset as (typeof AFFILIATE_ADMIN_EXPORTS)[number], orgId, new URL(request.url).searchParams, t, locale);
        if (!file.ok) return NextResponse.json({ error: 'invalid_query', field: file.field }, { status: 400 });
        return new NextResponse(file.csv, {
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="${dataset}-${new Date().toISOString().slice(0, 10)}.csv"`,
            'Cache-Control': 'private, no-store',
            ...(file.total > file.rows ? { 'X-Export-Truncated': String(file.total) } : {}),
          },
        });
      }
      case 'contributor-terms': {
        const { rows } = await buildAcceptanceReport(await tenantWhere(session));
        return NextResponse.json({ rows: rows.map((r) => ({ ...r, acceptedAt: r.acceptedAt ? r.acceptedAt.toISOString() : null })) });
      }
      case 'analytics':
      case 'analytics-full': {
        const [analytics, aging, funnel, dealValue] = await Promise.all([
          internal(analyticsGET, request, '/api/admin/analytics'),
          internal(agingGET, request, '/api/admin/analytics/aging'),
          internal(funnelGET, request, '/api/admin/analytics/funnel'),
          // The estimated value of won deals (#2424): `enabled: false` outside
          // MARKETING, and then no sheet is written.
          internal(dealValueGET, request, '/api/admin/analytics/deal-value'),
        ]);
        if (!analytics.ok) return NextResponse.json({ error: 'Export failed' }, { status: analytics.status });
        const scorecard = await loadProgramScorecard(await tenantWhere(session));
        const surveys = await loadSurveyOverview(await tenantWhere(session), locale);
        const outcomes = await loadOutcomeReport(await tenantWhere(session), defaultOutcomePeriod());
        const src = {
          analytics: analytics.body,
          aging: aging.body,
          funnel: funnel.body,
          dealValue: dealValue.ok ? dealValue.body : null,
          scorecard,
          surveys,
          outcomes,
        };
        // The screen's programme filter (#1652): the sub-reads above took it from
        // the query string; the registry sheets (Funnel, Mentors, …) take it
        // here, so a workbook exported from a filtered view says what that view
        // says. An invalid or foreign id has already failed the analytics read.
        const program = await resolveProgramFilter(new URL(request.url).searchParams.get('program'), await tenantWhere(session));
        if ('error' in program) return program.error;
        const relation = relationProgramWhere(program.filter);
        const ctx = {
          orgId,
          locale,
          stageOrgId: session.user.orgId ?? null,
          ...(Object.keys(relation).length > 0 ? { relation } : {}),
        };
        const sheets = dataset === 'analytics'
          ? await analyticsWorkbook(src, ctx, t, label)
          : await fullAnalyticsWorkbook(src, ctx, t, label);
        return NextResponse.json({ sheets });
      }
    }
  });
}
