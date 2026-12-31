// Merge a duplicate company into the one that stays (#4352). One transaction:
// every row that names the absorbed company moves (src/lib/mergeCompanyPlan.ts,
// checked against the schema), then the company is deleted. Never automatic —
// the route in front asks for the typed name and the admin's password.
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { withWriteConflictRetry } from '@/lib/writeConflictRetry';
import { areDifferentCompanies, vatKey } from '@/lib/companyDuplicateRule';
import { companyInterestScopeKey } from '@/lib/companyInterests';
import { mergeContactPermissions } from '@/lib/contactPermission';
import { hasValue } from '@/lib/mergeFieldRule';
import {
  COMPANY_COPY_IF_EMPTY,
  COMPANY_REPOINT,
  COMPANY_REPOINT_UNIQUE,
  mergeContacts,
  type CompanyChoiceField,
} from '@/lib/mergeCompanyPlan';
import { keepsFirstOutreach } from '@/lib/mergeUserPlan';
import { moveScheduledAudience } from '@/lib/scheduledAudience';
import { addCount, repointAll, repointLogs, repointUnique, type MergeCounts } from '@/lib/mergeRepoint';

export type CompanyMergeCode = 'same_company' | 'not_found' | 'org_mismatch' | 'different_companies' | 'verification_differs' | 'sample_data';

export class CompanyMergeError extends Error {
  constructor(public code: CompanyMergeCode) {
    super(`company merge refused: ${code}`);
  }
}

export interface CompanyMergeResult {
  counts: MergeCounts;
  /** What the absorbed company's identity was, for the audit row. */
  absorbed: { name: string; vatId: string | null; externalId: string | null };
  /** Permission rows of which only one per channel could stay. */
  droppedPermissions: Record<string, unknown>[];
}

export async function mergeCompanies(input: { primaryId: string; duplicateId: string; take?: readonly CompanyChoiceField[] }): Promise<CompanyMergeResult> {
  const { primaryId, duplicateId, take = [] } = input;
  if (primaryId === duplicateId) throw new CompanyMergeError('same_company');

  return withWriteConflictRetry(() => prisma.$transaction(
    async (tx) => {
      const counts: MergeCounts = {};
      const [primary, duplicate] = await Promise.all([
        tx.company.findUnique({ where: { id: primaryId } }),
        tx.company.findUnique({ where: { id: duplicateId } }),
      ]);
      if (!primary || !duplicate) throw new CompanyMergeError('not_found');
      if (primary.orgId !== duplicate.orgId) throw new CompanyMergeError('org_mismatch');
      if (primary.sampleData !== duplicate.sampleData) throw new CompanyMergeError('sample_data');
      const identity = (c: typeof primary) => ({ vat: vatKey(c.vatId), externalId: c.externalId?.trim() ?? '' });
      if (areDifferentCompanies(identity(primary), identity(duplicate))) throw new CompanyMergeError('different_companies');
      // A company that signed itself up and was not cleared yet would hand its
      // logins to a cleared one: the check (#1865) comes first.
      if (primary.verificationStatus !== duplicate.verificationStatus) throw new CompanyMergeError('verification_differs');

      // Every lead keeps its person (#4273). Read before anything moves: the
      // leads that follow the primary contact which is about to lose its place,
      // and the absorbed contacts the kept account already has a row for.
      const followers = await tx.mentorshipRelation.findMany({
        where: { companyId: take.includes('contact') ? primaryId : duplicateId, contactId: null },
        select: { id: true },
      });
      const bound = await tx.companyContact.findMany({
        where: { companyId: duplicateId, email: { not: null }, leads: { some: {} } },
        select: { id: true, email: true },
      });
      for (const contact of bound) {
        const same = await tx.companyContact.findFirst({ where: { companyId: primaryId, email: contact.email }, select: { id: true } });
        if (same) await tx.mentorshipRelation.updateMany({ where: { contactId: contact.id }, data: { contactId: same.id } });
      }

      await repointAll(tx, COMPANY_REPOINT, duplicateId, primaryId, counts, '');
      await repointUnique(tx, COMPANY_REPOINT_UNIQUE, duplicateId, primaryId, counts, '');

      for (const row of await tx.companyInterest.findMany({ where: { companyId: duplicateId } })) {
        const scopeKey = companyInterestScopeKey(primaryId, row.menteeId, row.requisitionId);
        const own = await tx.companyInterest.findFirst({ where: { scopeKey, id: { not: row.id } } });
        // One flag per person: the one set last is what the company thinks today.
        const keepOwn = !!own && own.updatedAt >= row.updatedAt;
        if (own) await tx.companyInterest.delete({ where: { id: keepOwn ? row.id : own.id } });
        if (!keepOwn) await tx.companyInterest.update({ where: { id: row.id }, data: { companyId: primaryId, scopeKey } });
        addCount(counts, own ? 'companyInterest.deduped' : 'companyInterest', 1);
      }

      for (const ask of await tx.candidateOutreach.findMany({ where: { companyId: duplicateId }, select: { id: true, menteeId: true, status: true } })) {
        const own = await tx.candidateOutreach.findUnique({
          where: { companyId_menteeId: { companyId: primaryId, menteeId: ask.menteeId } },
          select: { id: true, status: true },
        });
        const keepOwn = !!own && keepsFirstOutreach(own, ask);
        if (own) await tx.candidateOutreach.delete({ where: { id: keepOwn ? ask.id : own.id } });
        if (!keepOwn) await tx.candidateOutreach.update({ where: { id: ask.id }, data: { companyId: primaryId } });
        addCount(counts, own ? 'candidateOutreach.deduped' : 'candidateOutreach', 1);
      }

      const { primary: contact, extra } = mergeContacts(primary, duplicate, take.includes('contact'));
      if (extra) {
        const email = extra.contactEmail?.trim() || null;
        const name = extra.contactName?.trim() || email || extra.contactPhone?.trim() || '';
        const known = await tx.companyContact.findFirst({ where: { companyId: primaryId, ...(email ? { email } : { name }) }, select: { id: true } });
        let personId = known?.id;
        if (!personId) {
          const row = await tx.companyContact.create({
            data: { orgId: primary.orgId, companyId: primaryId, name, email, phone: extra.contactPhone, position: extra.contactPosition },
            select: { id: true },
          });
          personId = row.id;
          addCount(counts, 'companyContact', 1);
        }
        await tx.mentorshipRelation.updateMany({ where: { id: { in: followers.map((r) => r.id) } }, data: { contactId: personId } });
      }
      const permissions = await mergeContactPermissions(tx, { fromId: duplicateId, toId: primaryId, contactEmail: contact.contactEmail });
      addCount(counts, 'contactPermission', permissions.moved);

      if (primary.orgId) await moveScheduledAudience(tx, primary.orgId, 'companyIds', duplicateId, primaryId);
      await repointLogs(tx, duplicateId, primaryId, counts);

      const from = duplicate as unknown as Record<string, unknown>;
      const own = primary as unknown as Record<string, unknown>;
      const data: Record<string, unknown> = {
        contactName: contact.contactName,
        contactEmail: contact.contactEmail,
        contactPhone: contact.contactPhone,
        contactPosition: contact.contactPosition,
      };
      for (const group of COMPANY_COPY_IF_EMPTY) {
        if (!hasValue(own[group[0]]) && hasValue(from[group[0]])) for (const field of group) data[field] = from[field];
      }
      for (const field of take) if (field !== 'contact' && hasValue(from[field])) data[field] = from[field];
      // A source's rollback deletes what that source created (#2959). A record a
      // person typed in, or another source made, is part of this one from now on.
      if (primary.createdBySource !== duplicate.createdBySource) data.createdBySource = null;

      // The logo's file goes where its address goes; the other one ends with its record.
      if (data.logoUrl) {
        await tx.companyLogo.deleteMany({ where: { companyId: primaryId } });
        addCount(counts, 'companyLogo', (await tx.companyLogo.updateMany({ where: { companyId: duplicateId }, data: { companyId: primaryId } })).count);
      }

      // Delete first: the VAT number and the page address are unique per tenant.
      await tx.company.delete({ where: { id: duplicateId } });
      await tx.duplicateDismissal.deleteMany({ where: { kind: 'COMPANY', OR: [{ aId: duplicateId }, { bId: duplicateId }] } });
      await tx.company.update({ where: { id: primaryId }, data: data as Prisma.CompanyUncheckedUpdateInput });

      return {
        counts,
        absorbed: { name: duplicate.name, vatId: duplicate.vatId, externalId: duplicate.externalId },
        droppedPermissions: permissions.dropped,
      };
    },
    { timeout: 120_000, maxWait: 10_000 },
  ));
}
