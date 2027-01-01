// An enquiry from a company we already know (docs/marketing-vertical/demo-form.md
// § A company that writes again). Converting it is refused — that would be a
// second account — so it is linked to the account it belongs to: the account
// and its lead show the text, and whoever looks after them is told in the app.
//
// The claim is the conversion's (src/lib/inquiryLead.ts): one conditional UPDATE
// on a row that belongs to no company yet, so an attach and a conversion cannot
// both win.
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { notify } from '@/lib/notify';
import { logger } from '@/lib/logger';
import { applyInquiryPermission } from '@/lib/contactPermissionDoi';
import { normalizeAddress } from '@/lib/contactPermissionRule';
import { CLAIM_STALE_MS } from '@/lib/inquiryLead';
import { hasSalesSurface, salesLeadHref } from '@/lib/salesSurface';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { withinTenant, type TenantWhere } from '@/lib/tenantFilter';

/** Who looks after this account: its newest open lead's owner on the sales side, else the account's own. */
async function keeperOf(company: { id: string; accountOwnerId: string | null }, tenant: TenantWhere, sales: boolean) {
  const lead = sales
    ? await prisma.mentorshipRelation.findFirst({
        where: withinTenant({ companyId: company.id, status: 'ACTIVE' as const, mentor: { isActive: true } }, tenant),
        orderBy: { startDate: 'desc' },
        select: { id: true, mentorId: true },
      })
    : null;
  const userId = lead?.mentorId ?? company.accountOwnerId;
  const user = userId ? await prisma.user.findFirst({ where: { id: userId, isActive: true }, select: { id: true, role: true } }) : null;
  return user ? { ...user, leadId: lead?.id ?? null } : null;
}

export type AttachOutcome =
  | { kind: 'attached'; companyId: string; companyName: string; closed: boolean }
  | { kind: 'not_found' }
  | { kind: 'already_converted' };

export async function attachInquiryToCompany(input: {
  inquiryId: string;
  companyId: string;
  orgId: string;
  tenant: TenantWhere;
  /** Null when a returning company's request found its account by itself. */
  actor: { id: string; email: string | null } | null;
  request?: Request;
}): Promise<AttachOutcome> {
  const { orgId, tenant, actor } = input;
  const [inquiry, company] = await Promise.all([
    prisma.companyInquiry.findFirst({ where: withinTenant({ id: input.inquiryId }, tenant), select: { id: true, email: true } }),
    prisma.company.findFirst({
      where: withinTenant({ id: input.companyId }, tenant),
      select: { id: true, name: true, contactEmail: true, accountOwnerId: true },
    }),
  ]);
  if (!inquiry || !company) return { kind: 'not_found' };

  const capabilities = await shellCapabilities(orgId);
  const keeper = await keeperOf(company, tenant, hasSalesSurface('MENTOR', capabilities));
  const now = new Date();
  const claimed = await prisma.companyInquiry.updateMany({
    where: withinTenant(
      {
        id: inquiry.id,
        convertedCompanyId: null,
        OR: [{ convertedAt: null }, { convertedAt: { lt: new Date(now.getTime() - CLAIM_STALE_MS) } }],
      },
      tenant,
    ),
    data: {
      convertedCompanyId: company.id,
      convertedAt: now,
      // Linking is not answering: closed only when somebody has it on their desk.
      ...(keeper ? { status: 'CLOSED' as const, handledAt: now, handledById: actor?.id ?? keeper.id } : {}),
    },
  });
  if (claimed.count !== 1) return { kind: 'already_converted' };

  // They wrote again, so the account is not over after all.
  await prisma.company.updateMany({ where: withinTenant({ id: company.id, archivedAt: { not: null } }, tenant), data: { archivedAt: null } });

  // The permission is the account's, for one address: another person of the
  // same company proves nothing about the contact on file.
  if (company.contactEmail && normalizeAddress(company.contactEmail) === normalizeAddress(inquiry.email)) {
    try {
      await applyInquiryPermission({ inquiryId: inquiry.id, orgId, companyId: company.id });
    } catch (error) {
      logger.error('Inquiry contact permission failed', { error });
    }
  }
  await logActivity({
    action: 'company.inquiry.attached',
    orgId,
    actorId: actor?.id ?? null,
    actorEmail: actor?.email ?? null,
    targetType: 'company_inquiry',
    targetId: inquiry.id,
    detail: `company=${company.id}${actor ? '' : ' (same contact)'}`,
    ...(input.request ? { request: input.request } : {}),
  });
  if (keeper && keeper.id !== actor?.id) {
    const link =
      keeper.leadId && hasSalesSurface(keeper.role, capabilities)
        ? salesLeadHref(keeper.leadId)
        : keeper.role === 'ADMIN' ? `/admin/companies/${company.id}` : undefined;
    await notify(keeper.id, 'company.inquiryAgain', { companyName: company.name }, link);
  }
  return { kind: 'attached', companyId: company.id, companyName: company.name, closed: !!keeper };
}

/**
 * The account a public request belongs to when its sender is the contact of a
 * lead somebody is working on right now. Exactly one, or nobody: a guess would
 * put one company's words on another's account.
 */
export async function openAccountOfContact(email: string, tenant: TenantWhere): Promise<string | null> {
  const found = await prisma.company.findMany({
    where: withinTenant(
      {
        contactEmail: normalizeAddress(email),
        sampleData: false,
        mentorships: { some: withinTenant({ status: 'ACTIVE' as const, mentor: { isActive: true } }, tenant) },
      },
      tenant,
    ),
    select: { id: true },
    take: 2,
  });
  return found.length === 1 ? found[0].id : null;
}
