// A further lead at an account that already exists (#4273, docs/company-contacts.md
// § Leads): another person of the same company, with their own stage, value and
// follow-up. Off per org until the `leadsPerAccount` setting says 'many' — the
// default keeps the create-only answer `account_exists`.
//
// The import's writer stays create-only: an account it matches is never touched.
// This one is asked for by a person who saw that answer and named the account.
// Nothing is mailed. SERVER-ONLY (Prisma); the caller has checked the session,
// the MARKETING org and that the account is the caller's to work with.
import type { Prisma } from '@prisma/client';
import { raiseRelationCreated } from '@/lib/relationCreatedEvent';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { AlreadyMentoredError, findActiveMentorship, lockMentees } from '@/lib/activeMentorship';
import { contactAsPrimary, hasPrimary, normalizeContact } from '@/lib/companyContactsRule';
import { normalizePhoneKey } from '@/lib/duplicateDetection';
import { findOrCreateSource } from '@/lib/leadSource';
import type { MarketingImportOwner } from '@/lib/marketingImportStore';
import { CONTACT_IS_USER, leadContactKey, leadStandInEmail } from '@/lib/marketingImport';
import { NO_LOGIN_PASSWORD } from '@/lib/menteeAccount';
import { runWithOrg } from '@/lib/orgContext';
import { startStageKey } from '@/lib/pipeline';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { samePerson } from '@/lib/secondLeadRule';
import { resolveSettingRaw } from '@/lib/settingsResolver';
import { stageTrialWindow } from '@/lib/trialWindow';
import { createUser } from '@/lib/userCreate';

/** May an account of this org hold several leads? */
export async function manyLeadsPerAccount(orgId: string): Promise<boolean> {
  return (await resolveSettingRaw('leadsPerAccount', { orgId })) === 'many';
}

export type SecondLeadOutcome =
  | { kind: 'created'; companyId: string; leadId: string; relationId: string; stage: string }
  | { kind: 'not_found' }
  | { kind: typeof CONTACT_IS_USER }
  | { kind: 'contact_in_funnel'; leadId: string }
  | { kind: 'invalid'; reason: string };

export async function createLeadAtAccount(input: {
  orgId: string;
  owner: MarketingImportOwner;
  companyId: string;
  fields: { contactName?: string; contactEmail?: string; contactPhone?: string; source?: string; stage?: string };
  actor: { id: string; email: string | null };
  request?: Request;
}): Promise<SecondLeadOutcome> {
  const { orgId, owner, companyId, fields } = input;
  return runWithOrg(orgId, async () => {
    const stages = await resolvePipelineStages(orgId);
    const stage = fields.stage?.trim() || startStageKey(stages);
    const chosen = stages.find((s) => s.key === stage);
    if (!chosen || chosen.isOffPath) return { kind: 'invalid', reason: 'stage' };

    const person = normalizeContact({ name: fields.contactName, email: fields.contactEmail, phone: fields.contactPhone });
    const key = leadContactKey({ contactEmail: person.email ?? '', contactPhone: person.phone ?? '' }, true);
    if (!key) return { kind: 'invalid', reason: 'contact' };
    person.name ||= person.email ?? person.phone ?? '';
    if (person.email && (await prisma.user.count({ where: { orgId, email: person.email, role: { not: 'MENTEE' } } }))) {
      return { kind: CONTACT_IS_USER };
    }
    // Outside the transaction, as in the import: a lost race is re-read there.
    const sourceId = fields.source?.trim() ? (await findOrCreateSource(orgId, fields.source.trim())).id : null;
    const now = new Date();
    const trial = await stageTrialWindow({ orgId, toStage: stage, enteredAt: now, existing: null });

    const leadWhere = { orgId, role: 'MENTEE' as const, email: { in: [key, leadStandInEmail(key, orgId)] } };
    const known = await prisma.user.findFirst({ where: leadWhere, select: { id: true } });

    let done: SecondLeadOutcome;
    try {
      done = await prisma.$transaction(async (tx): Promise<SecondLeadOutcome> => {
        await lockMentees(tx, known ? [known.id] : []);
        // The account's lock: a double click makes one lead, not two.
        await tx.$queryRaw`SELECT id FROM \`Company\` WHERE id = ${companyId} FOR UPDATE`;
        const company = await tx.company.findFirst({
          where: { id: companyId, orgId },
          select: { id: true, contactName: true, contactEmail: true, contactPhone: true, contactPosition: true, contacts: { select: { id: true, email: true, phone: true } } },
        });
        if (!company) return { kind: 'not_found' };
        const phoneKey = normalizePhoneKey(person.phone);
        const isPrimary = samePerson(person.email, phoneKey, company.contactEmail, normalizePhoneKey(company.contactPhone));
        const row = isPrimary ? null : company.contacts.find((c) => samePerson(person.email, phoneKey, c.email, normalizePhoneKey(c.phone)));
        const unbound = await tx.mentorshipRelation.findMany({ where: { companyId, contactId: null }, select: { status: true, menteeId: true } });

        // This person already has an open lead here.
        const open = isPrimary
          ? unbound.find((r) => r.status === 'ACTIVE')
          : row
            ? await tx.mentorshipRelation.findFirst({ where: { contactId: row.id, status: 'ACTIVE' }, select: { menteeId: true } })
            : null;
        if (open) return { kind: 'contact_in_funnel', leadId: open.menteeId };

        const lead = await tx.user.findFirst({ where: leadWhere, select: { id: true } });
        if (lead && (await findActiveMentorship(tx, lead.id))) return { kind: 'contact_in_funnel', leadId: lead.id };

        const contactId = isPrimary ? null : row ? row.id : await addPerson(tx, { ...company, orgId }, person, unbound.length > 0);
        const leadId = lead?.id ?? (await newLead(tx, { orgId, companyId, email: leadStandInEmail(key, orgId), person, sourceId, source: fields.source?.trim() || null, actorId: input.actor.id }));
        if (lead) await tx.user.update({ where: { id: lead.id }, data: { companyId } });
        const relation = await tx.mentorshipRelation.create({
          data: { orgId, mentorId: owner.id, menteeId: leadId, companyId, contactId, pipelineStatus: stage, ...trial },
          select: { id: true },
        });
        return { kind: 'created', companyId, leadId, relationId: relation.id, stage };
      });
    } catch (e) {
      if (e instanceof AlreadyMentoredError) return { kind: 'contact_in_funnel', leadId: e.menteeId };
      throw e;
    }
    if (done.kind === 'created') {
      await raiseRelationCreated({ relationId: done.relationId, orgId, mentorId: owner.id, menteeId: done.leadId, companyId, actorId: input.actor.id });
      await logActivity({
        action: 'marketing.account.lead_added',
        orgId,
        actorId: input.actor.id,
        actorEmail: input.actor.email,
        targetType: 'Company',
        targetId: companyId,
        detail: `manual stage=${stage} lead=${done.leadId}`,
        ...(input.request ? { request: input.request } : {}),
      });
    }
    return done;
  });
}

/**
 * The new person in the account's address book. They become the primary contact
 * only of an account that has none AND no lead yet: a lead without a contact of
 * its own follows the primary, and would otherwise show this person.
 */
async function addPerson(
  tx: Prisma.TransactionClient,
  company: { id: string; orgId: string; contactName: string | null; contactEmail: string | null; contactPhone: string | null; contactPosition: string | null },
  person: ReturnType<typeof normalizeContact>,
  hasLeads: boolean,
): Promise<string | null> {
  if (!hasPrimary(company) && !hasLeads) {
    await tx.company.update({ where: { id: company.id }, data: contactAsPrimary(person) });
    return null;
  }
  const row = await tx.companyContact.create({ data: { ...person, companyId: company.id, orgId: company.orgId }, select: { id: true } });
  return row.id;
}

/** The lead person: a record, never a login — the same shape as the import's (marketingImportStore.ts). */
async function newLead(
  tx: Prisma.TransactionClient,
  input: { orgId: string; companyId: string; email: string; person: ReturnType<typeof normalizeContact>; sourceId: string | null; source: string | null; actorId: string },
): Promise<string> {
  const created = await createUser(
    tx,
    {
      data: {
        orgId: input.orgId,
        email: input.email,
        password: NO_LOGIN_PASSWORD,
        role: 'MENTEE',
        fullName: input.person.name,
        phone: input.person.phone,
        skills: [],
        companyId: input.companyId,
        referralSource: input.source,
        sourceId: input.sourceId,
      },
      select: { id: true },
    },
    { source: 'marketing_import', actorId: input.actorId },
  );
  return created.id;
}
