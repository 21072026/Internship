import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { isGoogleCalendarConfigured, isGoogleCalendarEnabled } from '@/lib/googleCalendar';
import { resolveOrgId } from '@/lib/orgScope';
import { prisma } from '@/lib/prisma';

// GET — the state of the Google Calendar integration (#417, #709). The client
// integrations page reads env only through this endpoint.
//
// `configured` and `enabled` are different questions and both are reported:
// credentials can sit in the env for a staging trial long before the operator
// wants meetings flowing into real calendars. `connections` counts the people of
// the CALLER'S organization who connected their own account: a count over every
// tenant told one of them about the others.
export async function GET(request: Request) {
  const gate = await requirePermission('org.integrations.read', { request });
  if ('error' in gate) return gate.error;
  const connections = await prisma.calendarConnection.count({ where: { provider: 'GOOGLE', user: { orgId: resolveOrgId(gate.session) } } });
  return NextResponse.json({
    configured: isGoogleCalendarConfigured(),
    enabled: isGoogleCalendarEnabled(),
    connections,
  });
}
