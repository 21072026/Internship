import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { z } from 'zod';
import { createPasswordResetToken } from '@/lib/passwordReset';
import { mailIsOnItsWay } from '@/lib/mailDeliveryRule';
import { sendPasswordResetEmail } from '@/services/emailService';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { emailTakenInOrgWorld } from '@/lib/userWorld';
import { requirePermission } from '@/lib/authz';
import { createUser } from '@/lib/userCreate';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { logger } from '@/lib/logger';
import { TEXT_LIMITS } from '@/lib/textLimits';

const schema = z.object({
  companyId: z.string().min(1),
  email: z.email(),
  fullName: z.string().trim().min(1).max(TEXT_LIMITS.userFullName),
});

// POST — admin provisions a read-only COMPANY login for a company. The user is
// created unverified with a placeholder password and emailed a set-password link.
export async function POST(request: Request) {
  const gate = await requirePermission('company.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  // No company logins in a vertical without the company portal (#2348 MKT-2).
  // In MARKETING a company is the customer, and the portal it would land on
  // (/company) reads the funnel — lead names, owners, stages. `capability_missing`
  // is the code the admin form branches on.
  if (!(await shellCapabilities(session.user.orgId)).includes('placements')) {
    return NextResponse.json(
      { error: 'Company logins are not part of your organization\'s product.', code: 'capability_missing', capability: 'placements' },
      { status: 403 },
    );
  }

  return await withTenantScope(session, async () => {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
  }
  const { companyId, email, fullName } = parsed.data;

  // Same tenant only (#2542): the company must be one this admin can see —
  // otherwise a login would be minted into another tenant's customer record.
  const orgId = resolveOrgId(session);
  const company = await prisma.company.findFirst({ where: withinTenant({ id: companyId }, await tenantWhere(session)) });
  if (!company) return NextResponse.json({ error: 'Company not found' }, { status: 404 });

  // "Already exists" means IN THE ADMIN'S WORLD (#2590): the same mailbox may
  // hold an account in the other product (a marketing user is a different
  // person-record from an internship company login), and refusing this
  // provisioning because of it would lock the person out of the world they were
  // just invited into. The check follows the CALLER's org, never the address.
  if (await emailTakenInOrgWorld(email, orgId)) {
    return NextResponse.json({ error: 'An account with this email already exists', code: 'email_taken' }, { status: 409 });
  }

  const user = await createUser(prisma, {
    // `orgId` by hand: with MT_ENFORCE_ISOLATION off nothing fills it in, and
    // the admin's own (org-scoped) user list would not show the account.
    data: { email, fullName, role: 'COMPANY', companyId, orgId, password: '!company-no-login', emailVerified: false, skills: [] },
  }, { source: 'admin', actorId: session.user.id });

  const token = await createPasswordResetToken(user.id, 'SET_INITIAL');
  // #1720: the account is seconds old and has no `preferredLanguage` yet, so the
  // activation mail is written in the CREATING admin's language — the same rule
  // an invitation follows, and for the same reason: the person setting the
  // account up is the only one who knows anything about the recipient.
  const creator = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { preferredLanguage: true },
  });
  // The link is emailed and NOT returned (#987, the decision recorded in
  // docs/pii-access-lifecycle.md). It is a live, single-use credential: putting
  // it in an HTTP response body puts it in reverse-proxy logs, browser
  // devtools and every screen share — the same leak #875 closed for
  // /api/admin/users/[id]/reset-password. Neither admin screen ever read it.
  // Derived from what the transport actually reported, not from "did not
  // throw" (#1431): sendEmail returns normally on the demo-mode and
  // no-SMTP paths, and reading that silence as success is what told an admin
  // an account was reachable when nobody could sign in to it.
  let emailSent = true;
  try {
    emailSent =
      mailIsOnItsWay(await sendPasswordResetEmail({
        to: user.email,
        token,
        fullName: user.fullName,
        purpose: 'SET_INITIAL',
        orgId: user.orgId,
        locale: creator?.preferredLanguage,
      }));
  } catch (e) {
    logger.error('Company-user set-password email failed', { error: e });
    emailSent = false;
  }

  await logActivity({
    action: 'companyuser.created',
    level: 'warning',
    actorId: session.user.id,
    actorEmail: session.user.email ?? null,
    targetType: 'user',
    targetId: user.id,
    // Say so in the audit trail when the mail failed: the account exists and
    // cannot be reached, which is exactly the state somebody will be trying to
    // explain later.
    detail: emailSent ? `company ${company.name}` : `company ${company.name} — set-password email failed to send`,
    request,
  });
  // `emailSent: false` means the account exists but nobody can get into it.
  // Before #987 this was swallowed and the admin was told "created", full stop.
  return NextResponse.json({ ok: true, emailSent });
  });
}
