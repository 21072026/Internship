import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, signInAsFreshUser } from './helpers/auth';
import { E2E_GOOGLE_MOCK_PORT, E2E_MICROSOFT_MOCK_PORT } from '../playwright.config';
import { freshIp } from './helpers/rateLimit';

// Scheduling is limited to 20 a minute per address: this file spends its own.
test.use({ extraHTTPHeaders: freshIp('calendar-free-busy') });

// Provider free/busy (#1997): a block that exists only in the mentor's real
// Google calendar refuses a booking, as bare busy time — never its title. A
// connection without the scope, or a provider that fails, falls back to
// today's database-only answer, and the failure is noted on the connection.

const MOCK = `http://127.0.0.1:${E2E_GOOGLE_MOCK_PORT}`;
const PW = 'FreeBusy123!';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function nextWeekWednesday(hourUtc: number): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  const sinceMonday = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() + (7 - sinceMonday + 2) * DAY + hourUtc * HOUR);
}

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a block only in the real calendar refuses a booking; no scope or a failing provider degrades to the database', async ({ page, request }) => {
  test.slow();
  const mentorEmail = uniqueEmail('fb-mentor');
  const menteeEmail = uniqueEmail('fb-mentee');
  const mentor = await seedUser(mentorEmail, PW, 'MENTOR', 'FB Mentor');
  const mentee = await seedUser(menteeEmail, PW, 'MENTEE', 'FB Mentee');
  const rel = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id, status: 'ACTIVE' } });
  const busyStart = nextWeekWednesday(10);
  try {
    // The mentor connects Google, the way google-calendar.spec does it.
    await signInAndSettle(page, mentorEmail, PW, '/mentor');
    const consent = await page.request.get('/api/integrations/google/connect', { maxRedirects: 0 });
    const state = new URL(consent.headers()['location']).searchParams.get('state')!;
    await page.request.get(`/api/integrations/google/callback?code=ok&state=${encodeURIComponent(state)}`, { maxRedirects: 0 });
    const conn = await prisma.calendarConnection.findUniqueOrThrow({ where: { userId_provider: { userId: mentor.id, provider: 'GOOGLE' } } });
    expect(conn.scope).toContain('calendar.freebusy');

    // Wednesday 10:00–11:00 is taken in the real calendar — something this app never saw.
    await request.post(`${MOCK}/__freebusy`, { data: { busy: [{ start: busyStart.toISOString(), end: new Date(busyStart.getTime() + HOUR).toISOString() }] } });

    const book = (at: Date, title = 'One-to-one') =>
      page.request.post('/api/meetings', { data: { relationIds: [rel.id], title, scheduledAt: at.toISOString() } });
    const refused = await book(new Date(busyStart.getTime() + HOUR / 2));
    expect(refused.status()).toBe(409);
    // Busy, and nothing more: the provider's "summary" never crosses the boundary.
    expect(await refused.json()).toMatchObject({ code: 'conflict', conflictsWith: { title: '', startsAt: busyStart.toISOString() } });
    // Back to back with it is fine.
    expect((await book(new Date(busyStart.getTime() + HOUR), 'Right after')).ok()).toBeTruthy();

    // The mentee sees the hour as taken — on their request and on the picker.
    await signInAsFreshUser(page, menteeEmail, PW, '/portal');
    const ask = await page.request.post('/api/meeting-requests', { data: { relationId: rel.id, topic: 'Career', proposedAt: busyStart.toISOString() } });
    expect(ask.status()).toBe(409);
    const avail = await (await page.request.get(`/api/availability?mentorId=${mentor.id}`)).json();
    expect(avail.busy).toContainEqual({ start: busyStart.toISOString(), end: new Date(busyStart.getTime() + HOUR).toISOString() });
    expect(JSON.stringify(avail)).not.toContain('Dentist');
    expect(JSON.stringify(await ask.json())).not.toContain('Dentist');

    // A connection granted before the scope existed: exactly today's behaviour.
    await prisma.calendarConnection.update({ where: { id: conn.id }, data: { scope: 'https://www.googleapis.com/auth/calendar.events openid email' } });
    const later = new Date(busyStart.getTime() + DAY);
    await request.post(`${MOCK}/__freebusy`, { data: { busy: [{ start: later.toISOString(), end: new Date(later.getTime() + HOUR).toISOString() }] } });
    await signInAsFreshUser(page, mentorEmail, PW, '/mentor');
    expect((await book(later, 'Unscoped')).ok()).toBeTruthy();
    // …and the account card offers — does not force — a reconnect.
    const status = await (await page.request.get('/api/integrations/calendar/status')).json();
    expect(status.providers.find((p: { provider: string }) => p.provider === 'google')).toMatchObject({ connected: true, freeBusy: false });

    // A failing provider degrades to the database answer and says so on the connection.
    await prisma.calendarConnection.update({ where: { id: conn.id }, data: { scope: conn.scope, lastError: null } });
    await request.post(`${MOCK}/__freebusy`, { data: { fail: true } });
    const evenLater = new Date(busyStart.getTime() + 2 * DAY);
    // Read on a path that pushes nothing to Google afterwards — a successful
    // push would rightly overwrite `lastError` with "fine" again.
    await signInAsFreshUser(page, menteeEmail, PW, '/portal');
    const degraded = await page.request.post('/api/meeting-requests', { data: { relationId: rel.id, topic: 'Provider down', proposedAt: evenLater.toISOString() } });
    expect(degraded.status()).toBe(201);
    expect((await prisma.calendarConnection.findUniqueOrThrow({ where: { id: conn.id } })).lastError).toContain('Free/busy unavailable');

    // Nothing from the provider was stored anywhere.
    expect(await prisma.meeting.count({ where: { relationId: rel.id, title: { contains: 'Dentist' } } })).toBe(0);
  } finally {
    await request.post(`${MOCK}/__freebusy`, { data: {} });
    await prisma.meeting.deleteMany({ where: { relationId: rel.id } });
    await prisma.meetingRequest.deleteMany({ where: { relationId: rel.id } });
    await prisma.calendarEventLink.deleteMany({ where: { connection: { userId: mentor.id } } }).catch(() => {});
    await prisma.calendarConnection.deleteMany({ where: { userId: mentor.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { id: rel.id } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(mentorEmail);
  }
});

// #4425: Outlook counts as well, and a meeting mirrored to a calendar does not
// stand in its own way when it is moved — with either provider.
for (const provider of ['google', 'microsoft'] as const) {
  test(`${provider}: a real appointment refuses a booking, the meeting's own entry does not refuse its move`, async ({ page, request }) => {
    test.slow();
    const email = uniqueEmail(`own-${provider}`);
    const menteeEmail = uniqueEmail(`own-${provider}-mentee`);
    const mentor = await seedUser(email, PW, 'MENTOR', 'Own Mentor');
    const mentee = await seedUser(menteeEmail, PW, 'MENTEE', 'Own Mentee');
    const rel = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id, status: 'ACTIVE' } });
    const at = nextWeekWednesday(provider === 'google' ? 13 : 16);
    const plus = (minutes: number) => new Date(at.getTime() + minutes * 60_000);
    const block = (from: Date, minutes: number) => ({ start: from.toISOString(), end: new Date(from.getTime() + minutes * 60_000).toISOString() });
    const setBusy = (blocks: object[]) =>
      provider === 'google'
        ? request.post(`${MOCK}/__freebusy`, { data: { busy: blocks } })
        : request.post(`http://127.0.0.1:${E2E_MICROSOFT_MOCK_PORT}/__busy`, { data: { events: blocks } });
    try {
      await signInAndSettle(page, email, PW, '/mentor');
      const consent = await page.request.get(`/api/integrations/${provider}/connect`, { maxRedirects: 0 });
      const state = new URL(consent.headers()['location']).searchParams.get('state')!;
      await page.request.get(`/api/integrations/${provider}/callback?code=ok&state=${encodeURIComponent(state)}`, { maxRedirects: 0 });

      // An appointment two hours later that this app never saw; an unanswered invitation at `at`.
      const dentist = block(plus(120), 60);
      await setBusy(provider === 'microsoft' ? [dentist, { ...block(at, 60), showAs: 'tentative' }] : [dentist]);
      const book = (when: Date) => page.request.post('/api/meetings', { data: { relationIds: [rel.id], title: 'One-to-one', scheduledAt: when.toISOString(), durationMinutes: 60 } });
      const refused = await book(plus(150));
      expect(refused.status()).toBe(409);
      expect(await refused.json()).toMatchObject({ code: 'conflict', conflictsWith: { title: '' } });
      expect((await book(at)).ok()).toBeTruthy();
      const meeting = await prisma.meeting.findFirstOrThrow({ where: { relationId: rel.id } });

      // Now the calendar holds the meeting too. Half an hour later overlaps its own old slot …
      await expect.poll(() => prisma.calendarEventLink.count({ where: { meetingId: meeting.id } })).toBe(1);
      await setBusy([dentist, block(at, 60)]);
      const move = (when: Date) => page.request.patch(`/api/meetings/${meeting.id}`, { data: { scheduledAt: when.toISOString() } });
      expect((await move(plus(30))).status()).toBe(200);
      // … and straight back again: the answer from before the move is not reused.
      await expect.poll(async () => (await prisma.calendarEventLink.findFirstOrThrow({ where: { meetingId: meeting.id } })).pushedAt.getTime()).toBeGreaterThan(meeting.createdAt.getTime());
      await setBusy([dentist, block(plus(30), 60)]);
      expect((await move(at)).status()).toBe(200);
      // The real appointment still counts.
      expect((await move(plus(90))).status()).toBe(409);
    } finally {
      await setBusy([]);
      await prisma.meeting.deleteMany({ where: { relationId: rel.id } });
      await prisma.calendarConnection.deleteMany({ where: { userId: mentor.id } });
      await prisma.mentorshipRelation.deleteMany({ where: { id: rel.id } });
      await cleanupByEmail(menteeEmail);
      await cleanupByEmail(email);
    }
  });
}
