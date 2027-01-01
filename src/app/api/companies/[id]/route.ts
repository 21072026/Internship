import { logAdminChange } from '@/lib/activity';
import { NextResponse } from 'next/server';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { requireCompanySeat } from '@/lib/companySeatGate';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { requiredOrgTenant, tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { z } from 'zod';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { OPEN_POSITION_STATUS, openPositionsInclude } from '@/lib/openPositions';
import { redactCompanyForReader } from '@/lib/companyVisibility';
import { NO_MATCH, scopeForRole, logScopeDenial, andScope } from '@/lib/authzScope';
import { logViewActivity } from '@/lib/activity';
import { requirePermission, requireRoleOrPermission } from '@/lib/authz';
import { companySelfEditRefusedFields } from '@/lib/companyVerification';
import { isSafeWebsiteUrl } from '@/lib/employerPage';
import { employerPagesFor, ensureEmployerSlug } from '@/lib/employerPageStore';
import { countryCodes } from '@/lib/countryNames';
import { logger } from '@/lib/logger';

// Tenant (#2542): every handler here looks the company up with
// `withinTenant({ id }, await tenantWhere(session))`, so another tenant's company is a
// 404 — the same answer as an id that does not exist. Hand-written on purpose:
// the central middleware only engages with MT_ENFORCE_ISOLATION on, which it
// is nowhere today, and `assertSameOrg()` was a no-op for the same reason
// until #3588.

const updateCompanySchema = z.object({
  name: z.string().trim().min(1).max(TEXT_LIMITS.companyName).optional(),
  description: z.string().max(TEXT_LIMITS.companyDescription).optional(),
  contactEmail: z.email().max(TEXT_LIMITS.companyContactEmail).optional().or(z.literal('')),
  industry: z.string().max(TEXT_LIMITS.companyIndustry).optional(),
  logoUrl: z.url().max(TEXT_LIMITS.companyLogoUrl).or(z.literal('')).optional(),
  size: z.string().max(TEXT_LIMITS.companySize).optional(),
  address: z.string().max(TEXT_LIMITS.companyAddress).optional(),
  // ISO-3166-1 alpha-2; '' clears it. A public role needs it (#4565).
  country: z.string().max(TEXT_LIMITS.companyCountry).refine((v) => v === '' || countryCodes().includes(v), 'ISO country code').optional(),
  quota: z.number().int().min(0).max(10000).nullable().optional(),
  // The id this account carries in the product the tenant sells (#2446), typed
  // in by an ADMIN on /admin/companies/[id] (#2560). `null` or a blank string
  // clears it. 191 = the column's VARCHAR width.
  externalId: z.string().trim().max(191).nullable().optional(),
  // The public employer page (#1867). The website becomes a link on a public
  // page, so https only and no credentials; '' clears it.
  about: z.string().max(TEXT_LIMITS.companyAbout).optional(),
  websiteUrl: z.string().max(TEXT_LIMITS.companyWebsiteUrl).refine((v) => v === '' || isSafeWebsiteUrl(v), 'https URL').optional(),
  isPublicProfile: z.boolean().optional(),
  publicRoles: z.boolean().optional(),
  // Into the archive and back; refused while a role of theirs is still open.
  archived: z.boolean().optional(),
  // No `needs` any more (#1875). This PUT used to delete every CompanyNeed of
  // the company and recreate them — new ids on every save, so each edit handed
  // the deploy's converter a fresh set of rows to turn into requisitions. Open
  // positions are Requisitions now; a legacy `needs` key is stripped by zod.
});

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Fail-closed role scoping (#2431) — see GET /api/companies for the why.
    // The 403 / 404 split is the repo's existing convention (authzScope.ts
    // header, e2e/authz-idor.spec.ts), deliberately NOT the inherited backlog's
    // "always 404": a role whose scope is UNDEFINED gets 403 and an audit row,
    // because that is a client asking a question it was never meant to ask; an
    // id that is merely OUTSIDE a defined scope gets the same 404 as an id that
    // does not exist, so the detail route confirms nothing about foreign rows.
    const scope = await scopeForRole(session.user, 'company');
    if (!scope) {
      // The route pattern, not the requested id: every other call site logs a
      // literal route (see `/api/projects`, `/api/mentorship`), so the denials
      // group, and an attacker-supplied id never lands in `ActivityLog.targetId`.
      await logScopeDenial(session.user, 'GET /api/companies/[id]');
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    // The nested relations are PII (mentee names + e-mails), so they follow the
    // `relation` scope rather than riding along with the company: a mentor who
    // reaches a company through one relation must not read the other mentors'
    // mentees at that company. ADMIN's `{}` and COMPANY's `companyId = own`
    // leave the payload exactly as it was.
    //
    // A COMPANY reader in a vertical without `placements` (MARKETING, #2348
    // MKT-2) gets its company and none of its relations: there they are the
    // funnel — the lead, its owner, its stage — and the company is the
    // customer. The same rule as the COMPANY branch of GET /api/mentorship.
    const funnelHidden =
      session.user.role === 'COMPANY' && !(await shellCapabilities(session.user.orgId)).includes('placements');
    const relationScope = funnelHidden
      ? { id: NO_MATCH }
      : ((await scopeForRole(session.user, 'relation')) ?? { id: NO_MATCH });

    return await withTenantScope(session, async () => {
    const company = await prisma.company.findFirst({
      where: andScope(scope, withinTenant({ id }, await tenantWhere(session))),
      include: {
        requisitions: openPositionsInclude,
        mentorships: {
          where: relationScope,
          include: {
            mentor: { select: { id: true, fullName: true, email: true } },
            mentee: { select: { id: true, fullName: true, email: true } },
          },
        },
      },
    });

    if (!company) {
      return NextResponse.json({ error: 'Company not found' }, { status: 404 });
    }

    // Access log (#2433): "who read this customer record?" is an ActivityLog
    // question, so a successful read writes a `company.view` entry. A 404 is
    // not a read and writes nothing; a 403 already wrote its scope denial.
    // logViewActivity() never throws, and a repeat of the same read inside the
    // `viewLogWindowMinutes` window writes no second row (src/lib/viewLogRule.ts).
    // The entry names the REAL reader: behind an impersonated session that is
    // the admin, with `as <userId>` in `detail`. It carries no company name,
    // because the activity feed is not tenant-scoped yet.
    //
    // This is the read the product makes when an admin opens a company: the
    // edit dialog on /admin/companies fills itself from this route, not from
    // the paged list it was clicked in.
    await logViewActivity({
      action: 'company.view',
      reader: session.user,
      targetType: 'company',
      targetId: company.id,
      request,
    });

    // Which ROW this reader may fetch is the scope above (#2431); which
    // COLUMNS of it a non-admin may read is src/lib/companyVisibility.ts — the
    // tax id and the named contact's direct line are ADMIN-only even for a
    // MENTOR who legitimately reads this company.
    return NextResponse.json({
      company: redactCompanyForReader(company, session.user.role),
      ...(session.user.role === 'COMPANY' && { publicPages: await employerPagesFor(request.headers, company.orgId) }),
    });
    });
  } catch (error) {
    logger.error('Get company error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    // A COMPANY user may edit its OWN company's profile (#1865) — six fields,
    // nothing else; every other role needs `company.write`.
    const gate = await requireRoleOrPermission(['COMPANY'], 'company.write', { request });
    if ('error' in gate) return gate.error;
    const { session } = gate;

    return await withTenantScope(session, async () => {
    const body = await request.json().catch(() => null);
    if (!gate.admin) {
      // Another company's id answers like a missing one: 404, never a 403
      // that would confirm it exists.
      if (!session.user.companyId || session.user.companyId !== id) {
        return NextResponse.json({ error: 'Company not found' }, { status: 404 });
      }
      // Only the company's OWNER seat edits its profile (#1870).
      const seatGate = await requireCompanySeat(session, 'company.profile.write');
      if (seatGate) return seatGate;
      // Named and refused, never silently stripped: quota, name, externalId,
      // orgId and verificationStatus are the programme's to set.
      const refused = companySelfEditRefusedFields(body);
      if (refused.length) {
        return NextResponse.json({ error: 'These company fields cannot be changed', fields: refused, code: 'protected_fields' }, { status: 403 });
      }
    }
    const parsed = updateCompanySchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: z.flattenError(parsed.error) },
        { status: 400 }
      );
    }

    const { contactEmail, country, externalId: rawExternalId, about, websiteUrl, archived, ...companyData } = parsed.data;
    // Blank means "no external id", never an empty-string id that every other
    // blank would then collide with.
    const externalId = rawExternalId === undefined ? undefined : rawExternalId || null;

    const inTenant = await prisma.company.findFirst({
      where: withinTenant({ id }, await tenantWhere(session)),
      select: { id: true, archivedAt: true },
    });
    if (!inTenant) {
      return NextResponse.json({ error: 'Company not found' }, { status: 404 });
    }
    // Candidates would go on applying to a company nobody here looks at.
    if (archived && (await prisma.requisition.count({ where: withinTenant({ companyId: id, status: OPEN_POSITION_STATUS }, requiredOrgTenant(await tenantWhere(session))) })) > 0) {
      return NextResponse.json({ error: 'This company still has open roles', code: 'company_open_roles' }, { status: 409 });
    }

    // One external id, one account — within THIS tenant (#2560). There is no
    // unique index to lean on (see the `externalId` comment in
    // prisma/schema.prisma for why), so the question is asked here, and the
    // answer names the account that already holds it: an admin who typed a
    // merchant id twice needs to know WHICH record to fix, not just "taken".
    // Another tenant's row is invisible to this lookup on purpose — the same
    // merchant may be an account of two tenants. Check-then-write, not a
    // constraint: two admins saving the same id in the same instant can both
    // pass, which the usage feed then reports as ambiguous rather than guessing.
    if (externalId) {
      const holder = await prisma.company.findFirst({
        where: withinTenant({ externalId, NOT: { id } }, await tenantWhere(session)),
        select: { id: true, name: true },
      });
      if (holder) {
        return NextResponse.json(
          {
            error: 'This external id is already used by another company.',
            code: 'external_id_taken',
            conflict: holder,
          },
          { status: 409 }
        );
      }
    }

    const company = await prisma.company.update({
        where: { id },
        data: {
          ...companyData,
          // Only when the body names it: the edit form always sends the key
          // ('' clears it), but a partial PUT — the external-id editor on the
          // detail page sends nothing else — must not wipe the address.
          ...(contactEmail !== undefined && { contactEmail: contactEmail || null }),
          ...(country !== undefined && { country: country || null }),
          ...(externalId !== undefined && { externalId }),
          ...(about !== undefined && { about: about.trim() || null }),
          ...(archived !== undefined && { archivedAt: archived ? (inTenant.archivedAt ?? new Date()) : null }),
          ...(websiteUrl !== undefined && { websiteUrl: websiteUrl || null }),
        },
        include: { requisitions: openPositionsInclude },
      });
    // Publishing the employer page for the first time gives it its address
    // (#1867); a slug once given never moves, so a published link stays valid.
    if (company.isPublicProfile && !company.slug) {
      company.slug = await ensureEmployerSlug(company);
    }

    await logAdminChange(session, request, 'company.update', { type: 'Company', id }, company.name);
    return NextResponse.json({ company });
    });
  } catch (error) {
    logger.error('Update company error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const gate = await requirePermission('company.write', { request });
    if ('error' in gate) return gate.error;
    const { session } = gate;

    return await withTenantScope(session, async () => {
    const inTenant = await prisma.company.findFirst({
      where: withinTenant({ id }, await tenantWhere(session)),
      select: { id: true, name: true },
    });
    if (!inTenant) {
      return NextResponse.json({ error: 'Company not found' }, { status: 404 });
    }

    await prisma.company.delete({ where: { id } });
    await logAdminChange(session, request, 'company.delete', { type: 'Company', id }, inTenant.name);

    return NextResponse.json({ message: 'Company deleted successfully' });
    });
  } catch (error) {
    logger.error('Delete company error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
