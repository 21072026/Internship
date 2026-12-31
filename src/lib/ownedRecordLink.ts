import { notificationLink } from '@/lib/notificationLink';
import { shellCapabilities } from '@/lib/shellCapabilities';

/**
 * The record a mentor is told about, where they can open it: the mentee's page,
 * or the lead's in a vertical with the sales surface. A notice that names a
 * person opens that person, not the dashboard to look for them on.
 */
export async function ownedRecordLink(relation: { id: string; orgId: string | null }): Promise<string> {
  return notificationLink('MENTOR', 'relation', { relationId: relation.id }, { capabilities: await shellCapabilities(relation.orgId) });
}
