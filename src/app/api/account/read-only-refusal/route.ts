import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { actorFromSession, logPermissionDenial } from '@/lib/authz';
import { REFUSED_PATH_HEADER } from '@/lib/readOnlyTierRule';

// Where src/middleware.ts sends a write an OBSERVER admin may not make
// (src/lib/readOnlyTierRule.ts). The edge runtime has no database, so the denial
// row every refused permission leaves is written here. It always refuses and
// never reads the body; called directly it can only refuse.
async function refuse(request: Request) {
  const session = await getServerSession(authOptions);
  const actor = await actorFromSession(session);
  if (!session || !actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (actor.adminLevel === 'OBSERVER') {
    const path = request.headers.get(REFUSED_PATH_HEADER) ?? 'unknown';
    await logPermissionDenial({ ...actor, email: session.user.email ?? null }, 'write', path.slice(0, 180), 'not_in_tier');
  }
  return NextResponse.json({ code: 'permission_denied', error: 'Your access is read-only.' }, { status: 403 });
}

export async function POST(request: Request) {
  return refuse(request);
}

export async function PUT(request: Request) {
  return refuse(request);
}

export async function PATCH(request: Request) {
  return refuse(request);
}

export async function DELETE(request: Request) {
  return refuse(request);
}
