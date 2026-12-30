/**
 * The doors of the address-book writes (#2442). Removing, moving and making
 * somebody primary go through adminCompany(): a signed-in admin
 * who holds `company.write`, of an org whose product has the `companies` module, and a company inside that
 * admin's tenant. Another tenant's company id is the same 404 as one that does
 * not exist (#2542). Reads have their own, wider door in the GET handler.
 */
import { NextResponse } from 'next/server';
import type { Session } from 'next-auth';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireCapability } from '@/lib/capabilityGate';
import { sessionCan } from '@/lib/authz';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { normalizeContact, type ContactFields } from '@/lib/companyContactsRule';
import type { CompanyRef } from '@/lib/companyContacts';
import { salesPoolGate } from '@/lib/salesPoolGate';
import { accountNoteFacts } from '@/lib/accountNotes';
import { mayWriteAccountNote } from '@/lib/accountNoteRule';

export type AdminCompany = { session: Session; company: CompanyRef & { name: string } };

/**
 * The session + company, or the response that refuses the request. The caller
 * reads the session itself (`getServerSession` in the handler — what
 * scripts/check-route-auth.mjs looks for) and hands it over.
 */
export async function adminCompany(session: Session | null, companyId: string): Promise<AdminCompany | NextResponse> {
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // The live tier, not the role: a PROGRAM_ADMIN or an OBSERVER does not edit companies.
  if (!(await sessionCan(session, 'company.write'))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const gated = await requireCapability(session.user.orgId, 'companies');
  if (gated) return gated;
  const company = await findTenantCompany(session, companyId);
  if (!company) return NextResponse.json({ error: 'Company not found' }, { status: 404 });
  return { session, company };
}

/**
 * Adding and editing a contact (#4273): the admin above, and in a sales product
 * whoever may write the account's notes — they look after it or have a record of
 * their own there (src/lib/accountNoteRule.ts). Any other account is a 404.
 */
export async function contactEditor(session: Session | null, companyId: string): Promise<AdminCompany | NextResponse> {
  if (!session || session.user.role !== 'MENTOR') return adminCompany(session, companyId);
  const gate = await salesPoolGate(session);
  if (!gate.ok) return gate.response;
  const found = await accountNoteFacts(session, companyId);
  const company = found && mayWriteAccountNote(found.facts) ? await findTenantCompany(session, companyId) : null;
  if (!company) return NextResponse.json({ error: 'Company not found' }, { status: 404 });
  return { session, company };
}

/** A company of the caller's tenant, or null. */
export async function findTenantCompany(session: Session, companyId: string) {
  return prisma.company.findFirst({
    where: withinTenant({ id: companyId }, await tenantWhere(session)),
    select: { id: true, orgId: true, name: true },
  });
}

const contactSchema = z.object({
  name: z.string().trim().min(1).max(TEXT_LIMITS.companyContactName),
  email: z.string().trim().email().max(TEXT_LIMITS.companyContactEmail).optional().or(z.literal('')).nullable(),
  phone: z.string().trim().max(TEXT_LIMITS.companyContactPhone).optional().nullable(),
  position: z.string().trim().max(TEXT_LIMITS.companyContactPosition).optional().nullable(),
});

/** Parse and normalize a contact body; a body that is not one is the 400 to answer, naming its refused fields. */
export async function readContact(request: Request): Promise<ContactFields | NextResponse> {
  const parsed = contactSchema.safeParse(await request.json().catch(() => null));
  if (parsed.success) return normalizeContact(parsed.data);
  return NextResponse.json({ error: 'Invalid contact', details: z.flattenError(parsed.error) }, { status: 400 });
}

/** A lead is about this person (#4273): the lead has to move on first. */
export const CONTACT_HAS_LEAD = () =>
  NextResponse.json({ code: 'contact_has_lead', error: 'A lead is linked to this contact.' }, { status: 409 });

export const DUPLICATE_EMAIL = () =>
  NextResponse.json({ code: 'duplicate_email', error: 'This address is already in the account’s contacts.' }, { status: 409 });
