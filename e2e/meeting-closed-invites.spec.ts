import { test, expect } from '@playwright/test';
import crypto from 'crypto';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

// #4280 — an invitation mail stays in the inbox long after the meeting: its link
// must not collect an answer for something that is off or over, and a request
// whose hour went by must not turn into a meeting in the past.

const PW = 'ClosedInvite123!';
const DAY = 86_400_000;

test.afterAll(async () => { await prisma.$disconnect(); });

test('a cancelled or finished meeting takes no answer, no guest, and shows no link', async ({ page }) => {
  const mentorEmail = uniqueEmail('closed-mentor');
  const menteeEmail = uniqueEmail('closed-mentee');
  const mentor = await seedUser(mentorEmail, PW, 'MENTOR', 'Closed Mentor');
  const mentee = await seedUser(menteeEmail, PW, 'MENTEE', 'Closed Mentee');
  const rel = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id } });
  const make = (over: object) =>
    prisma.meeting.create({
      data: {
        relationId: rel.id, title: 'Closed call', createdById: mentor.id, scheduledAt: new Date(Date.now() + DAY),
        meetLink: 'https://meet.example.test/closed-room', rsvpToken: crypto.randomBytes(16).toString('hex'), ...over,
      },
    });
  try {
    const off = await make({ status: 'CANCELLED', cancelledAt: new Date() });
    const over = await make({ scheduledAt: new Date(Date.now() - 2 * DAY) });

    for (const [m, text] of [[off, /was cancelled/], [over, /already over/]] as const) {
      // The mail's own "yes" link, which answers by itself while the meeting is on.
      await page.goto(`/rsvp/${m.rsvpToken}?r=yes`);
      await expect(page.getByTestId('rsvp-closed')).toHaveText(text, { timeout: 15_000 });
      await expect(page.getByTestId('rsvp-accept')).toHaveCount(0);
      await expect(page.getByText('meet.example.test')).toHaveCount(0);
      const res = await page.request.post('/api/rsvp', { data: { token: m.rsvpToken, response: 'yes' } });
      expect(res.status()).toBe(409);
      expect((await res.json()).code).toBe('meeting_closed');
      expect((await prisma.meeting.findUniqueOrThrow({ where: { id: m.id } })).rsvp).toBe('PENDING');
    }
    expect(await prisma.notification.count({ where: { userId: mentor.id, type: 'rsvp.accepted' } })).toBe(0);

    const late = await prisma.meetingRequest.create({
      data: { relationId: rel.id, requestedById: mentee.id, topic: 'Waited too long', proposedAt: new Date(Date.now() - DAY) },
    });
    await signInAndSettle(page, mentorEmail, PW, '/mentor');
    const guest = await page.request.post(`/api/meetings/${off.id}/guests`, { data: { guests: [{ email: 'late.guest@external.example' }] } });
    expect(guest.status()).toBe(409);
    expect(await prisma.meetingGuest.count({ where: { meetingId: off.id } })).toBe(0);

    await page.goto(`/mentor/mentees/${rel.id}`);
    const row = page.getByTestId(`mreq-${late.id}`);
    await expect(page.getByTestId(`mreq-past-${late.id}`)).toBeVisible({ timeout: 15_000 });
    await expect(row.getByRole('button', { name: 'Accept' })).toBeDisabled();
    const accept = await page.request.patch(`/api/meeting-requests/${late.id}`, { data: { action: 'accept' } });
    expect(accept.status()).toBe(409);
    expect((await accept.json()).code).toBe('slot_in_past');
    expect((await page.request.patch(`/api/meeting-requests/${late.id}`, { data: { action: 'decline' } })).ok()).toBe(true);
  } finally {
    await prisma.meetingRequest.deleteMany({ where: { relationId: rel.id } });
    await prisma.meeting.deleteMany({ where: { relationId: rel.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { id: rel.id } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(mentorEmail);
  }
});
