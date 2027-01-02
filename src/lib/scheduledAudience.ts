// A scheduled announcement keeps its audience as criteria in JSON (#4847): ids of
// tags, cohorts and companies, keys of stages. No foreign key guards them. A row
// deleted before the send makes the announcement reach nobody, so the delete
// dialogs count it, and a merge takes it along. Server-only.
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { orgWhere, withinTenant } from '@/lib/tenantFilter';
import { parseAudience } from '@/lib/announcementAudience';
import { parseAttributeFilter } from '@/lib/orgAttributesRule';

export type AudienceList = 'tagIds' | 'cohortIds' | 'companyIds' | 'stages' | 'attributes';

async function scheduled(db: Prisma.TransactionClient, orgId: string) {
  const rows = await db.announcement.findMany({ where: withinTenant({ status: 'SCHEDULED' as const }, await orgWhere(orgId)), select: { id: true, audience: true } });
  return rows.map((r) => ({ id: r.id, audience: parseAudience(r.audience) }));
}

/** Per value of `list`: how many announcements waiting to go out name it. */
export async function scheduledAudienceCounts(orgId: string, list: AudienceList): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const { audience } of await scheduled(prisma, orgId)) for (const value of audience?.[list] ?? []) out[value] = (out[value] ?? 0) + 1;
  return out;
}

/** The same for one row, as a delete dialog's line: absent when there is none. */
export async function scheduledAnnouncementsNaming(orgId: string, list: AudienceList, id: string): Promise<{ scheduledAnnouncements?: number }> {
  const n = (await scheduledAudienceCounts(orgId, list))[id];
  return n ? { scheduledAnnouncements: n } : {};
}

/** How many announcements waiting to go out ask by one of the organisation's own fields. */
export async function scheduledAnnouncementsByAttribute(orgId: string, key: string): Promise<number> {
  return (await scheduled(prisma, orgId)).filter(({ audience }) => audience?.attributes?.some((a) => parseAttributeFilter(a)?.key === key)).length;
}

/** `from` became `to` (a merge): an announcement still waiting follows, in the merge's transaction. */
export async function moveScheduledAudience(tx: Prisma.TransactionClient, orgId: string, list: AudienceList, from: string, to: string): Promise<void> {
  for (const { id, audience } of await scheduled(tx, orgId)) {
    const values = audience?.[list] as string[] | undefined;
    if (!values?.includes(from)) continue;
    const next = [...new Set(values.map((v) => (v === from ? to : v)))];
    await tx.announcement.updateMany({ where: { id, status: 'SCHEDULED' }, data: { audience: { ...audience, [list]: next } } });
  }
}
