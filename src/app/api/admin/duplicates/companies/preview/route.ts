import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { ownerObjected } from '@/lib/contactPermissionRule';
import { COMPANY_CHOICE_FIELDS, contactText, suggestedCompany } from '@/lib/mergeCompanyPlan';
import { compareField } from '@/lib/mergeFieldRule';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';

// GET ?a=…&b=… — what a merge of these two companies would put together
// (#4352). Read-only; asks for the permission of the merge it prepares.
export async function GET(request: Request) {
  const gate = await requirePermission('company.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const gated = await requireCapability(session.user.orgId, 'companies');
  if (gated) return gated;
  const params = new URL(request.url).searchParams;
  const [aId, bId] = [params.get('a'), params.get('b')];
  if (!aId || !bId || aId === bId) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });

  return withTenantScope(session, async () => {
    const tenant = await tenantWhere(session);
    const companies = await prisma.company.findMany({
      where: withinTenant({ id: { in: [aId, bId] } }, tenant),
      include: {
        accountOwner: { select: { fullName: true } },
        contactPermissions: { select: { basis: true, revokedAt: true, revokedVia: true } },
        _count: {
          select: {
            mentorships: true,
            contacts: true,
            accountNotes: true,
            fromInquiries: true,
            requisitions: true,
            applications: true,
            offers: true,
            placements: true,
            projects: true,
            users: true,
          },
        },
      },
    });
    const a = companies.find((c) => c.id === aId);
    const b = companies.find((c) => c.id === bId);
    if (!a || !b) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    const value = (company: typeof a, field: (typeof COMPANY_CHOICE_FIELDS)[number]) =>
      field === 'contact' ? contactText(company) : company[field];
    // The owner is shown by name.
    const shown = (company: typeof a, field: (typeof COMPANY_CHOICE_FIELDS)[number]) => {
      const v = field === 'accountOwnerId' ? company.accountOwner?.fullName : value(company, field);
      return v === null || v === undefined || v === '' ? null : String(v);
    };
    const fields = COMPANY_CHOICE_FIELDS.flatMap((field) => {
      const comparison = compareField(value(a, field), value(b, field));
      return comparison ? [{ field, comparison, a: shown(a, field), b: shown(b, field) }] : [];
    });
    const describe = (company: typeof a) => {
      const { users, ...counts } = company._count;
      return { id: company.id, logins: users, objected: company.contactPermissions.some(ownerObjected), counts };
    };
    const facts = (company: typeof a) => ({
      id: company.id,
      externalId: company.externalId,
      logins: company._count.users,
      linked: Object.values(company._count).reduce((sum, n) => sum + n, 0),
      createdAt: company.createdAt,
    });
    return NextResponse.json({ fields, a: describe(a), b: describe(b), suggestedId: suggestedCompany(facts(a), facts(b)) });
  });
}
