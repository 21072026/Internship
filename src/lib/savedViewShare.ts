import type { Session } from 'next-auth';
import { can } from '@/lib/authz';
import { resolveOrgId } from '@/lib/orgScope';

/** Whether this admin may put a saved view in front of the whole team. */
export function mayShareViews(actor: Parameters<typeof can>[0], session: Session): Promise<boolean> {
  return can(actor, 'content.write', { orgId: resolveOrgId(session) }, session);
}
