import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { requireRoleOrPermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { resolveOrgId } from '@/lib/orgScope';
import { defaultOrgId } from '@/lib/defaultOrg';
import { personHref } from '@/lib/personHref';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { hasSalesSurface, salesLeadHref } from '@/lib/salesSurface';
import { salesBookScope, salesTeamReadAllowed } from '@/lib/salesBook';
import { parseRefs, refKey, type RecentKind } from '@/lib/recentRecords';

interface RecentHit { name: string; role?: string; kind?: 'company' | 'requisition' | 'campaign'; detail?: string | null; href: string }

// GET ?refs=person:…,company:… — the names of the records this browser opened
// last, in the order asked. The browser holds ids only, so each one is judged
// here as if it were searched for now: the caller's own organization, a mentor's
// own mentees, the sales records a rep may open (same rules as GET /api/search).
// What the caller may not open, or no longer exists, is left out without a word.
export async function GET(request: Request) {
  const gate = await requireRoleOrPermission(['MENTOR'], 'user.read', { request });
  if ('error' in gate) return gate.error;
  const { session, admin } = gate;
  return await withTenantScope(session, async () => {
    const params = new URL(request.url).searchParams;
    const refs = parseRefs(params.get('refs'));
    if (refs.length === 0) return NextResponse.json({ recent: [] });
    const ids = (kind: RecentKind) => refs.filter((r) => r.kind === kind).map((r) => r.id);
    const [tenant, capabilities] = await Promise.all([tenantWhere(session), shellCapabilities(session.user.orgId)]);
    const sales = (!admin || params.get('surface') === 'sales') && hasSalesSurface(session.user.role, capabilities);
    const hits = new Map<string, RecentHit>();

    if (sales || !admin) {
      const readable: Prisma.MentorshipRelationWhereInput = !sales
        ? { mentorId: session.user.id }
        : (await salesTeamReadAllowed(session)) ? {} : await salesBookScope(session);
      const [relations, companies] = await Promise.all([
        prisma.mentorshipRelation.findMany({
          where: withinTenant<Prisma.MentorshipRelationWhereInput>({ AND: [readable, { id: { in: ids('relation') } }] }, tenant),
          select: { id: true, mentee: { select: { fullName: true, role: true } }, company: { select: { name: true } } },
        }),
        sales
          ? prisma.company.findMany({
              where: withinTenant<Prisma.CompanyWhereInput>({ id: { in: ids('company') }, mentorships: { some: withinTenant(readable, tenant) } }, tenant),
              select: { id: true, name: true },
            })
          : [],
      ]);
      for (const r of relations) {
        hits.set(`relation:${r.id}`, { name: r.mentee.fullName, role: r.mentee.role, detail: r.company?.name, href: sales ? salesLeadHref(r.id) : `/mentor/mentees/${r.id}` });
      }
      for (const c of companies) hits.set(`company:${c.id}`, { name: c.name, kind: 'company', href: `/sales/accounts/${c.id}` });
    } else {
      const orgId = resolveOrgId(session) ?? (await defaultOrgId());
      const [people, companies, requisitions, campaigns] = await Promise.all([
        prisma.user.findMany({
          where: withinTenant<Prisma.UserWhereInput>({ id: { in: ids('person') } }, tenant),
          select: { id: true, fullName: true, role: true, company: { select: { name: true } } },
        }),
        prisma.company.findMany({ where: withinTenant<Prisma.CompanyWhereInput>({ id: { in: ids('company') } }, tenant), select: { id: true, name: true } }),
        // `Requisition.orgId` is required: the default org's `orgId IS NULL` branch is refused by Prisma.
        capabilities.includes('placements')
          ? prisma.requisition.findMany({ where: { id: { in: ids('requisition') }, orgId }, select: { id: true, title: true } })
          : [],
        capabilities.includes('companies')
          ? prisma.postCampaign.findMany({ where: withinTenant<Prisma.PostCampaignWhereInput>({ id: { in: ids('campaign') } }, tenant), select: { id: true, name: true } })
          : [],
      ]);
      for (const u of people) {
        const href = personHref('ADMIN', u, { mentorship: capabilities.includes('mentorship') });
        if (href) hits.set(`person:${u.id}`, { name: u.fullName, role: u.role, detail: u.company?.name, href });
      }
      for (const c of companies) hits.set(`company:${c.id}`, { name: c.name, kind: 'company', href: `/admin/companies/${c.id}` });
      for (const r of requisitions) hits.set(`requisition:${r.id}`, { name: r.title, kind: 'requisition', href: `/admin/requisitions/${r.id}` });
      for (const c of campaigns) hits.set(`campaign:${c.id}`, { name: c.name, kind: 'campaign', href: `/admin/acquisition/${c.id}` });
    }
    return NextResponse.json({ recent: refs.flatMap((r) => { const hit = hits.get(refKey(r)); return hit ? [{ ref: refKey(r), ...hit }] : []; }) });
  });
}
