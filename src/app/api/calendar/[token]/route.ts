import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { buildMeetingIcs, changeSequence } from '@/lib/ics';
import { meetingDurationMinutes } from '@/lib/meetingDuration';
import { enforceRateLimit } from '@/lib/rateLimit';
import { productNameForOrg } from '@/lib/orgBrand';

// GET — public .ics for a meeting, addressed by its unguessable RSVP token
// (the same credential used for the email RSVP links).
//
// An external guest's token works here too (#1446): they have no account, so
// the .ics is the only way the meeting reaches their calendar at all, and the
// file exposes nothing the invite email did not already tell them.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  // Second public surface addressed by a bare token, and this one prints the
  // join link twice (DESCRIPTION + LOCATION). Same budget as the RSVP read.
  const limited = enforceRateLimit(req, 'meeting-ics', { limit: 60, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;

  const { token } = await params;
  let meeting = await prisma.meeting.findUnique({ where: { rsvpToken: token } });
  if (!meeting) {
    const guest = await prisma.meetingGuest.findUnique({
      where: { rsvpToken: token },
      select: { meeting: true },
    });
    meeting = guest?.meeting ?? null;
  }
  if (!meeting) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // A no-time meeting has nothing to put in a calendar file.
  if (!meeting.scheduledAt) return NextResponse.json({ error: 'Meeting has no scheduled time' }, { status: 400 });
  // Called off (#1980). This route is a PUBLISH copy — "here is an event" — and
  // handing one out for a meeting that is off would put it back on the calendar
  // of whoever clicked. Withdrawing it from a client that already holds it is a
  // METHOD:CANCEL mail (#1982), not a file served from a bare token.
  if (meeting.status === 'CANCELLED') return NextResponse.json({ error: 'Meeting was cancelled' }, { status: 410 });

  // The meeting's product is its organizer's: the token may be a guest's, and
  // a guest has no account of their own to read one from. The organizer org's
  // brand name, else its vertical's default (#2936).
  const organizer = await prisma.user.findUnique({ where: { id: meeting.createdById }, select: { orgId: true } });
  const ics = buildMeetingIcs({
    product: await productNameForOrg(organizer?.orgId),
    uid: meeting.id,
    title: meeting.title,
    // Newer than the invitation once the meeting has moved (#4281).
    sequence: meeting.rescheduledAt ? changeSequence(meeting.createdAt) : 0,
    start: meeting.scheduledAt,
    // The stored length (#1984) — this file used to end every meeting after 30.
    durationMinutes: meetingDurationMinutes(meeting),
    description: meeting.meetLink ? `Join: ${meeting.meetLink}` : null,
    location: meeting.meetLink ?? null,
  });

  return new NextResponse(ics, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="meeting.ics"`,
    },
  });
}
