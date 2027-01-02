import { prisma } from '@/lib/prisma';
import { locales } from '@/i18n/config';
import { issuedCertificateTitlePrefix } from '@/lib/certificateLinkedIn';
import { rowOrgWhere, withinTenant, type TenantWhere } from '@/lib/tenantFilter';
import { certificateTitle } from '@/lib/certificateTemplates';

// The completed pairings whose mentee never got the certificate: a programme
// ends for everybody on one day, and each certificate was its own form.
// "Issued" is the portal card's reading (src/lib/certificateLinkedIn.ts): a
// CERTIFICATE written by somebody else, not a reference letter, and not older
// than the pairing it is for.

const completedWhere = () => ({
  status: 'COMPLETED' as const,
  // One that ended early or went to another mentor was not completed.
  OR: [{ lifecycleState: 'COMPLETED' }, { lifecycleState: null }],
});

/** The newest one each of these people got. `people` narrows whose documents are read. */
async function lastIssued(people: object): Promise<Map<string, { id: string; at: number }>> {
  const docs = await prisma.document.findMany({
    where: {
      owner: people,
      type: 'CERTIFICATE',
      isTemplate: false,
      OR: locales.map((l) => ({ title: { startsWith: issuedCertificateTitlePrefix(certificateTitle('CERTIFICATE', l)) } })),
    },
    select: { id: true, ownerId: true, uploaderId: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  const last = new Map<string, { id: string; at: number }>();
  for (const d of docs) {
    if (!d.ownerId || d.uploaderId === d.ownerId) continue;
    last.set(d.ownerId, { id: d.id, at: d.createdAt.getTime() });
  }
  return last;
}

export async function certificateMissingWhere(orgId: string | null) {
  const tenant = await rowOrgWhere(orgId);
  const last = await lastIssued({ AND: [tenant, { menteeRelations: { some: completedWhere() } }] });
  const pairs = last.size
    ? await prisma.mentorshipRelation.findMany({
        where: withinTenant({ menteeId: { in: [...last.keys()] }, ...completedWhere() }, tenant),
        select: { id: true, menteeId: true, startDate: true },
      })
    : [];
  const done = pairs.filter((p) => (last.get(p.menteeId)?.at ?? 0) >= p.startDate.getTime()).map((p) => p.id);
  return { ...completedWhere(), ...(done.length ? { id: { notIn: done } } : {}) };
}

/** Did this pairing's mentee already get one? Asked right before the next is written. */
export async function hasCertificate(relation: { menteeId: string; startDate: Date }): Promise<boolean> {
  return ((await lastIssued({ id: relation.menteeId })).get(relation.menteeId)?.at ?? 0) >= relation.startDate.getTime();
}

/** The certificates of a programme's completed pairings, one each, by name: what its closing event hands out. */
export async function issuedInProgram(cohortId: string, tenant: TenantWhere): Promise<string[]> {
  const pairs = await prisma.mentorshipRelation.findMany({
    where: withinTenant({ cohortId, ...completedWhere() }, tenant),
    select: { menteeId: true, startDate: true },
    orderBy: { mentee: { fullName: 'asc' } },
  });
  if (!pairs.length) return [];
  const last = await lastIssued({ id: { in: pairs.map((p) => p.menteeId) } });
  const ids = pairs.flatMap((p) => {
    const doc = last.get(p.menteeId);
    return doc && doc.at >= p.startDate.getTime() ? [doc.id] : [];
  });
  return [...new Set(ids)];
}
