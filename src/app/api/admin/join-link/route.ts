import { NextResponse } from 'next/server';
import { requirePermission, sessionCan } from '@/lib/authz';
import { joinLinkState } from '@/lib/joinLink';
import { settingsOrgOf } from '@/lib/settingsOrg';

// GET /api/admin/join-link — the caller's own organization's sign-up link and
// whether the caller may switch it (written through PUT /api/admin/settings).
export async function GET(request: Request) {
  const gate = await requirePermission('org.invite', { request });
  if ('error' in gate) return gate.error;
  const [link, canEdit] = await Promise.all([
    joinLinkState(await settingsOrgOf(gate.session)),
    sessionCan(gate.session, 'org.settings.write'),
  ]);
  return NextResponse.json({ link, canEdit });
}
