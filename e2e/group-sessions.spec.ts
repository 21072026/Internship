import { test, expect, type APIRequestContext } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInViaApi, signInAndSettle, gotoSettled } from './helpers/auth';
import { chooseOption } from './helpers/searchSelect';
import { acceptConfirmDialog, cancelConfirmDialog } from './helpers/confirm';
import { sendGroupEventReminders } from '../src/lib/groupEventReminders';
import { emailGroupPrefKey } from '../src/lib/emailGroups';
import { drainNotificationMail } from './helpers/notificationMail';

// Group sessions and office hours (#1856): publish → register to capacity →
// waitlist → cancel → promote, through the API, against a real database.
// The race the issue names is exercised for real: two registrations for the
// last seat are sent at once, and exactly one of them may get it.

const PASSWORD = 'GroupSession123!';

test.describe('group sessions', () => {
  let orgId: string;
  const emails: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const contexts: APIRequestContext[] = [];

  test.beforeAll(async () => {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const org = await prisma.organization.create({ data: { name: `Events Org ${stamp}`, slug: `events-${stamp}`, vertical: 'INTERNSHIP', plan: 'ENTERPRISE' } });
    orgId = org.id;
    const people: [string, 'ADMIN' | 'MENTOR' | 'MENTEE'][] = [
      ['admin', 'ADMIN'],
      ['host', 'MENTOR'],
      ['otherMentor', 'MENTOR'],
      ['a', 'MENTEE'],
      ['b', 'MENTEE'],
      ['c', 'MENTEE'],
    ];
    for (const [key, role] of people) {
      emails[key] = uniqueEmail(`events-${key}`);
      ids[key] = (await seedUser(emails[key], PASSWORD, role, `Events ${key}`, orgId)).id;
    }
  });

  test.afterAll(async () => {
    for (const ctx of contexts) await ctx.dispose();
    await prisma.job.deleteMany({ where: { orgId, name: 'notification.email' } });
    await prisma.programStep.deleteMany({ where: { orgId } });
    await prisma.programEvent.deleteMany({ where: { orgId } });
    await prisma.mentorshipRelation.deleteMany({ where: { orgId } });
    await prisma.cohort.deleteMany({ where: { orgId } });
    for (const email of Object.values(emails)) await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
  });

  async function as(playwright: { request: { newContext: () => Promise<APIRequestContext> } }, key: string) {
    const ctx = await playwright.request.newContext();
    contexts.push(ctx);
    const signed = await signInViaApi(ctx, emails[key], PASSWORD);
    expect(signed.ok, `${key} signs in`).toBe(true);
    return ctx;
  }

  test('publish → register to capacity → waitlist → cancel → promote, and attendance', async ({ playwright }) => {
    test.setTimeout(120_000);
    const host = await as(playwright, 'host');
    const [a, b, c, otherMentor] = await Promise.all([as(playwright, 'a'), as(playwright, 'b'), as(playwright, 'c'), as(playwright, 'otherMentor')]);

    const startsAt = new Date(Date.now() + 3 * 24 * 3600_000).toISOString();
    const created = await host.post('/api/events', {
      data: { title: 'Office hour', startsAt, timeZone: 'Europe/Berlin', durationMinutes: 45, capacity: 1, audience: 'MENTEES', publish: true, joinUrl: 'https://meet.example.com/office-hour' },
    });
    expect(created.status()).toBe(201);
    const eventId = (await created.json()).event.id as string;

    // The audience is told, in their own bell.
    await expect.poll(() => prisma.notification.count({ where: { userId: ids.a, type: 'event.published' } })).toBe(1);

    // A mentor is not the audience of a mentee session: it is not even visible.
    expect((await otherMentor.post(`/api/events/${eventId}/register`)).status()).toBe(404);
    // The host does not take a seat at their own session.
    expect((await host.post(`/api/events/${eventId}/register`)).status()).toBe(409);

    // Two people for the last seat, at once: one seat, one waitlist spot.
    const [ra, rb] = await Promise.all([a.post(`/api/events/${eventId}/register`), b.post(`/api/events/${eventId}/register`)]);
    const states = [(await ra.json()).state, (await rb.json()).state].sort();
    expect(states).toEqual(['REGISTERED', 'WAITLISTED']);
    const [first, second] = (await ra.json()).state === 'REGISTERED' ? [a, b] : [b, a];
    const secondId = second === a ? ids.a : ids.b;

    // Past capacity: waitlisted, never overbooked. A repeat click is not a second place.
    expect((await (await c.post(`/api/events/${eventId}/register`)).json()).state).toBe('WAITLISTED');
    const again = await c.post(`/api/events/${eventId}/register`);
    expect(again.status()).toBe(200);
    expect((await again.json()).alreadyRegistered).toBe(true);
    const row = await prisma.programEvent.findUniqueOrThrow({ where: { id: eventId }, select: { seatsTaken: true } });
    expect(row.seatsTaken).toBe(1);

    // The join link reaches only a confirmed registrant (and the host).
    expect((await (await second.get(`/api/events/${eventId}`)).json()).event.joinUrl).toBeNull();
    expect((await (await first.get(`/api/events/${eventId}`)).json()).event.joinUrl).toBe('https://meet.example.com/office-hour');
    // A participant gets no participant list, and nobody's registration token — there is none.
    const asParticipant = await (await first.get(`/api/events/${eventId}`)).json();
    expect(asParticipant.participants).toBeUndefined();
    expect(JSON.stringify(asParticipant)).not.toMatch(/token/i);

    // The seat holder gives it up: the FIRST person waiting is promoted and told.
    expect((await first.delete(`/api/events/${eventId}/register`)).status()).toBe(200);
    expect((await (await second.get(`/api/events/${eventId}`)).json()).event.myRegistration.state).toBe('REGISTERED');
    expect((await (await c.get(`/api/events/${eventId}`)).json()).event.myRegistration.state).toBe('WAITLISTED');
    await expect.poll(() => prisma.notification.count({ where: { userId: secondId, type: 'event.promoted' } })).toBe(1);
    // …and mailed through sendEmail() — the delivery log has the row, whatever the transport did with it.
    const secondEmail = second === a ? emails.a : emails.b;
    await expect
      .poll(async () => {
        await drainNotificationMail([secondId]);
        return prisma.emailLog.count({ where: { to: secondEmail, category: 'meeting-invite', subject: { contains: 'Office hour' } } });
      })
      .toBe(1);

    // Raising the cap fills from the waitlist too.
    expect((await host.patch(`/api/events/${eventId}`, { data: { capacity: 2 } })).status()).toBe(200);
    expect((await (await c.get(`/api/events/${eventId}`)).json()).event.myRegistration.state).toBe('REGISTERED');
    // …and lowering it below the people already in is refused.
    expect((await host.patch(`/api/events/${eventId}`, { data: { capacity: 1 } })).status()).toBe(409);

    // Attendance waits for the session; then the host records it and the participant reads it back.
    expect((await host.patch(`/api/events/${eventId}/attendance`, { data: { userId: ids.c, attendance: 'ATTENDED' } })).status()).toBe(409);
    await prisma.programEvent.update({ where: { id: eventId }, data: { startsAt: new Date(Date.now() - 2 * 3600_000) } });
    expect((await c.patch(`/api/events/${eventId}/attendance`, { data: { userId: ids.c, attendance: 'ATTENDED' } })).status()).toBe(404);
    expect((await host.patch(`/api/events/${eventId}/attendance`, { data: { userId: ids.c, attendance: 'ATTENDED' } })).status()).toBe(200);
    const participants = (await (await host.get(`/api/events/${eventId}`)).json()).participants as { userId: string; attendance: string | null }[];
    expect(participants.find((p) => p.userId === ids.c)?.attendance).toBe('ATTENDED');
    const past = (await (await c.get('/api/events?when=past')).json()).events as { id: string; myRegistration: { attendance: string } }[];
    expect(past.find((e) => e.id === eventId)?.myRegistration.attendance).toBe('ATTENDED');
  });

  test('a mentee registers from the portal and is told about the group video limit', async ({ page, playwright }) => {
    test.setTimeout(120_000);
    const host = await as(playwright, 'host');
    const startsAt = new Date(Date.now() + 5 * 24 * 3600_000).toISOString();
    // No pasted link, no place: the room comes from resolveMeetingLink().
    const created = await host.post('/api/events', {
      data: { title: 'Kickoff briefing', startsAt, timeZone: 'Europe/Berlin', durationMinutes: 30, capacity: 5, audience: 'MENTEES', publish: true },
    });
    expect(created.status()).toBe(201);
    const eventId = (await created.json()).event.id as string;

    await signInAndSettle(page, emails.a, PASSWORD, '/portal');
    await gotoSettled(page, '/portal/events');
    const card = page.getByTestId(`event-card-${eventId}`);
    await expect(card).toContainText('Kickoff briefing');
    await card.getByTestId(`event-register-${eventId}`).click();
    await expect(card.getByTestId(`event-my-state-${eventId}`)).toBeVisible();
    await expect(card.getByTestId(`event-seats-${eventId}`)).toContainText('1/5');
    // A confirmed registrant gets the link; on the public Jitsi server the five-minute limit is stated.
    const { joinUrl: link } = await prisma.programEvent.findUniqueOrThrow({ where: { id: eventId }, select: { joinUrl: true } });
    if (!link) throw new Error('a session without a place gets a room');
    await expect(card.getByRole('link', { name: /join/i })).toHaveAttribute('href', link);
    if (new URL(link).hostname === 'meet.jit.si') await expect(card.getByTestId(`event-video-note-${eventId}`)).toBeVisible();
  });

  test('the host edits a published session; registered people hear about the time and the place', async ({ page, playwright }) => {
    test.setTimeout(120_000);
    const host = await as(playwright, 'host');
    const mentee = await as(playwright, 'b');
    const startsAt = new Date(Date.now() + 6 * 24 * 3600_000);
    startsAt.setUTCSeconds(0, 0);
    const created = await host.post('/api/events', {
      data: { title: 'Portfolio clnic', startsAt: startsAt.toISOString(), timeZone: 'Asia/Tokyo', durationMinutes: 30, capacity: 4, audience: 'MENTEES', publish: true, joinUrl: 'https://meet.example.com/clinic' },
    });
    const eventId = (await created.json()).event.id as string;
    expect((await mentee.post(`/api/events/${eventId}/register`)).status()).toBe(201);
    const told = (type: string) => prisma.notification.count({ where: { userId: ids.b, type, link: { contains: eventId } } });

    await signInAndSettle(page, emails.host, PASSWORD, '/mentor');
    await gotoSettled(page, '/mentor/events');
    const card = page.getByTestId(`event-card-${eventId}`);
    await card.getByTestId(`event-edit-${eventId}`).click();
    const form = card.getByTestId('event-edit-form');
    await form.getByTestId('event-title').fill('Portfolio clinic');

    // A refusal is said in the form, and the typed text stays.
    await page.route(`**/api/events/${eventId}`, (route) => route.abort());
    await form.getByTestId('event-edit-submit').click();
    await expect(form.getByTestId('event-form-error')).toContainText('No connection');
    await page.unroute(`**/api/events/${eventId}`);
    await form.getByTestId('event-edit-submit').click();
    await expect(form).toHaveCount(0);
    await expect(card).toContainText('Portfolio clinic');
    // A new title moves nothing: same instant, same link, nobody is told.
    const row = () => prisma.programEvent.findUniqueOrThrow({ where: { id: eventId }, select: { startsAt: true, joinUrl: true, location: true } });
    expect(await row()).toEqual({ startsAt, joinUrl: 'https://meet.example.com/clinic', location: null });
    expect(await told('event.updated')).toBe(0);
    expect(await told('event.placeChanged')).toBe(0);

    // From a call to a room: the link goes, and the registered mentee hears it.
    await card.getByTestId(`event-edit-${eventId}`).click();
    await form.getByTestId('event-location').fill('Room 7');
    await form.getByTestId('event-join-url').fill('');
    await form.getByTestId('event-edit-submit').click();
    await expect(form).toHaveCount(0);
    expect(await row()).toEqual({ startsAt, joinUrl: null, location: 'Room 7' });
    await expect.poll(() => told('event.placeChanged')).toBe(1);

    // A new time is the other notice; the place is not announced again.
    const later = new Date(startsAt.getTime() + 24 * 3600_000).toISOString();
    expect((await host.patch(`/api/events/${eventId}`, { data: { startsAt: later } })).status()).toBe(200);
    await expect.poll(() => told('event.updated')).toBe(1);
    expect(await told('event.placeChanged')).toBe(1);
    expect((await mentee.patch(`/api/events/${eventId}`, { data: { title: 'Mine' } })).status()).toBe(404);
  });

  test('an admin names the host at creation and hands the session over later', async ({ page, playwright }) => {
    test.setTimeout(120_000);
    const admin = await as(playwright, 'admin');
    const host = await as(playwright, 'host');
    const res = await admin.post('/api/events', {
      data: { title: 'Handed over', startsAt: new Date(Date.now() + 2 * 24 * 3600_000).toISOString(), timeZone: 'Europe/Berlin', durationMinutes: 30, audience: 'MENTEES', location: 'Room 3', hostId: ids.host, publish: false },
    });
    expect(res.status()).toBe(201);
    const eventId = (await res.json()).event.id as string;
    const hosts = (key: string) => prisma.notification.count({ where: { userId: ids[key], type: 'event.hosting' } });
    await expect.poll(() => hosts('host')).toBe(1);

    await signInAndSettle(page, emails.admin, PASSWORD, '/admin');
    await gotoSettled(page, '/admin/events');
    await page.getByTestId(`event-edit-${eventId}`).click();
    const form = page.getByTestId('event-edit-form');
    await expect(form.getByTestId('event-host')).toHaveValue(ids.host);
    await chooseOption(form, 'event-host', { value: ids.otherMentor, label: 'Events otherMentor' });
    await form.getByTestId('event-edit-submit').click();
    await expect(form).toHaveCount(0);
    expect((await prisma.programEvent.findUniqueOrThrow({ where: { id: eventId } })).hostId).toBe(ids.otherMentor);
    await expect.poll(() => hosts('otherMentor')).toBe(1);

    // It is the new host's now, a mentor hands over nothing, and a mentee cannot host.
    expect((await host.patch(`/api/events/${eventId}`, { data: { title: 'Mine' } })).status()).toBe(404);
    const other = await as(playwright, 'otherMentor');
    expect((await other.patch(`/api/events/${eventId}`, { data: { hostId: ids.host } })).status()).toBe(200);
    expect((await prisma.programEvent.findUniqueOrThrow({ where: { id: eventId } })).hostId).toBe(ids.otherMentor);
    expect((await admin.patch(`/api/events/${eventId}`, { data: { hostId: ids.a } })).status()).toBe(400);
  });

  test('an ended session is past and only past, its link still opens, and it is never announced', async ({ page, playwright }) => {
    test.setTimeout(120_000);
    const host = await as(playwright, 'host');
    const make = async (title: string, publish: boolean, startedMinutesAgo: number) => {
      const res = await host.post('/api/events', {
        data: { title, startsAt: new Date(Date.now() + 24 * 3600_000).toISOString(), timeZone: 'Europe/Berlin', durationMinutes: 60, audience: 'MENTEES', location: 'Room 2', publish },
      });
      const id = (await res.json()).event.id as string;
      await prisma.programEvent.update({ where: { id }, data: { startsAt: new Date(Date.now() - startedMinutesAgo * 60_000) } });
      return id;
    };
    const ended = await make('Ended talk', true, 120);
    const live = await make('Live talk', true, 10);
    const staleDraft = await make('Stale draft', false, 120);

    const idsOf = async (query: string) => ((await (await host.get(`/api/events${query}`)).json()).events as { id: string }[]).map((e) => e.id);
    const [upcoming, past] = [await idsOf(''), await idsOf('?when=past')];
    expect(upcoming).toContain(live);
    expect(upcoming).not.toContain(ended);
    expect(past).toContain(ended);
    expect(past).not.toContain(live);

    const refused = await host.patch(`/api/events/${staleDraft}`, { data: { publish: true } });
    expect(refused.status()).toBe(400);
    expect((await refused.json()).code).toBe('starts_in_past');
    expect(await prisma.notification.count({ where: { link: { contains: staleDraft } } })).toBe(0);

    // The bell's link to a session that is over by now finds it under Past.
    await signInAndSettle(page, emails.host, PASSWORD, '/mentor');
    await gotoSettled(page, `/mentor/events?event=${ended}`);
    await expect(page.getByTestId(`event-card-${ended}`)).toBeInViewport();
    await expect(page.getByTestId('event-tab-past')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId(`event-participant-list-${ended}`)).toBeVisible();
    await expect(page.getByTestId(`event-publish-${staleDraft}`)).toHaveCount(0);
    await expect(page.getByTestId(`event-edit-${staleDraft}`)).toBeVisible();
  });

  test('a dropped connection is said on the card, and a failed list offers a retry', async ({ page, playwright }) => {
    test.setTimeout(120_000);
    const host = await as(playwright, 'host');
    const created = await host.post('/api/events', {
      data: { title: 'Flaky line', startsAt: new Date(Date.now() + 4 * 24 * 3600_000).toISOString(), timeZone: 'Europe/Berlin', audience: 'MENTEES', location: 'Room 3', publish: true },
    });
    const eventId = (await created.json()).event.id as string;

    await signInAndSettle(page, emails.c, PASSWORD, '/portal');
    await page.route('**/api/events?*', (route) => route.abort());
    await gotoSettled(page, '/portal/events');
    await expect(page.getByTestId('events-load-error')).toBeVisible();
    await page.unroute('**/api/events?*');
    await page.getByTestId('events-load-error-retry').click();
    const card = page.getByTestId(`event-card-${eventId}`);
    await expect(card).toBeVisible();

    await page.route(`**/api/events/${eventId}/register`, (route) => route.abort());
    await card.getByTestId(`event-register-${eventId}`).click();
    await expect(card.getByTestId('event-notice')).toContainText('No connection');
    await page.unroute(`**/api/events/${eventId}/register`);
    await card.getByTestId(`event-register-${eventId}`).click();
    await expect(card.getByTestId(`event-my-state-${eventId}`)).toBeVisible();
  });

  test('the host and everyone with a place are reminded once per lead, again after a move, and never on the waitlist (#4222)', async () => {
    test.setTimeout(120_000);
    const now = Date.now();
    const seed = (title: string, minutesAhead: number, over: { publishedAt?: Date | null; cancelledAt?: Date } = {}) =>
      prisma.programEvent.create({
        data: {
          orgId, hostId: ids.host, createdById: ids.host, title, startsAt: new Date(now + minutesAhead * 60_000), timeZone: 'Europe/Berlin',
          durationMinutes: 45, capacity: 1, audience: 'MENTEES', location: 'Room 9', publishedAt: new Date(), ...over,
          registrations: { create: [{ userId: ids.a, state: 'REGISTERED' }, { userId: ids.b, state: 'WAITLISTED' }] },
        },
        select: { id: true },
      });
    const session = await seed('Reminded', 23 * 60);
    const silent = [await seed('Too early', 30 * 60), await seed('Draft', 50, { publishedAt: null }), await seed('Called off', 50, { cancelledAt: new Date() })];
    const bells = (userId: string, id = session.id) => prisma.notification.count({ where: { userId, type: 'event.reminder', link: { contains: id } } });
    const mails = () => prisma.notificationDelivery.count({ where: { userId: ids.a, eventKey: 'event.reminder', channel: 'email' } });

    await sendGroupEventReminders(new Date(now));
    await sendGroupEventReminders(new Date(now + 15 * 60_000));
    expect([await bells(ids.host), await bells(ids.a), await bells(ids.b)]).toEqual([1, 1, 0]);
    expect(await mails()).toBe(1);
    for (const s of silent) expect(await bells(ids.a, s.id)).toBe(0);
    expect((await prisma.notification.findFirstOrThrow({ where: { userId: ids.a, type: 'event.reminder' } })).link).toBe(`/portal/events?event=${session.id}`);

    // The hour-before lead is its own reminder; so is the same lead on a new date.
    await sendGroupEventReminders(new Date(now + (22 * 60 + 15) * 60_000));
    expect(await bells(ids.a)).toBe(2);
    await prisma.programEvent.update({ where: { id: session.id }, data: { startsAt: new Date(now + 47 * 60 * 60_000) } });
    await sendGroupEventReminders(new Date(now + 24 * 60 * 60_000));
    expect(await bells(ids.a)).toBe(3);
    expect(await mails()).toBe(3);

    // Whoever switched reminder mails off keeps the bell and gets no mail.
    await prisma.user.update({ where: { id: ids.a }, data: { notificationPrefs: { [emailGroupPrefKey('meeting_reminders')]: false } } });
    const optedOut = await seed('Bell only', 50);
    const earlier = await prisma.notificationDelivery.findMany({ where: { userId: ids.a }, select: { id: true } });
    await sendGroupEventReminders(new Date(now));
    await sendGroupEventReminders(new Date(now));
    expect(await bells(ids.a, optedOut.id)).toBe(1);
    // Counted for this session only: the app's worker may send an earlier queued
    // mail meanwhile, and reads the switched-off preference for that one too.
    const skipped = await prisma.notificationDelivery.count({
      where: { userId: ids.a, eventKey: 'event.reminder', channel: 'email', status: 'SKIPPED', id: { notIn: earlier.map((d) => d.id) } },
    });
    expect([skipped, await mails()]).toEqual([1, 4]);
  });

  test('a seat of a capped session is given up only after asking, and attendance opens at the door (#4222)', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const event = await prisma.programEvent.create({
      data: {
        orgId, hostId: ids.host, createdById: ids.host, title: 'Door check', startsAt: new Date(Date.now() + 10 * 60_000), timeZone: 'Europe/Berlin',
        durationMinutes: 45, capacity: 3, audience: 'MENTEES', location: 'Room 9', publishedAt: new Date(),
        registrations: { create: [{ userId: ids.a, state: 'REGISTERED' }, { userId: ids.c, state: 'REGISTERED' }] },
      },
      select: { id: true },
    });
    const card = page.getByTestId(`event-card-${event.id}`);
    const mine = () => prisma.eventRegistration.count({ where: { eventId: event.id, userId: ids.a, state: 'REGISTERED' } });

    await signInAndSettle(page, emails.a, PASSWORD, '/portal');
    await gotoSettled(page, '/portal/events');
    await card.getByTestId(`event-unregister-${event.id}`).click();
    await cancelConfirmDialog(page);
    expect(await mine()).toBe(1);
    await card.getByTestId(`event-unregister-${event.id}`).click();
    await acceptConfirmDialog(page);
    await expect(card.getByTestId('event-notice')).toContainText('no longer registered');
    expect(await mine()).toBe(0);

    // Ten minutes before the start the host ticks people off as they arrive.
    const hostContext = await browser.newContext();
    const hostPage = await hostContext.newPage();
    await signInAndSettle(hostPage, emails.host, PASSWORD, '/mentor');
    await gotoSettled(hostPage, `/mentor/events?event=${event.id}`);
    const list = hostPage.getByTestId(`event-participant-list-${event.id}`);
    await expect(list).toBeVisible();
    await expect(list.getByTestId(`event-attendance-${ids.c}`)).toBeEnabled();
    await hostContext.close();
  });

  test('a past session is ticked off in one step and copied for the next date', async ({ page }) => {
    test.setTimeout(120_000);
    const event = await prisma.programEvent.create({
      data: {
        orgId, hostId: ids.host, createdById: ids.host, title: 'Monthly circle', startsAt: new Date(Date.now() - 2 * 3600_000), timeZone: 'Europe/Berlin',
        durationMinutes: 75, capacity: 8, audience: 'MENTEES', location: 'Room 4', publishedAt: new Date(),
        registrations: { create: [{ userId: ids.a, state: 'REGISTERED' }, { userId: ids.b, state: 'REGISTERED' }, { userId: ids.c, state: 'REGISTERED', attendance: 'NO_SHOW' }] },
      },
      select: { id: true },
    });
    await signInAndSettle(page, emails.admin, PASSWORD, '/admin');
    await gotoSettled(page, `/admin/events?event=${event.id}`);
    const list = page.getByTestId(`event-participant-list-${event.id}`);
    await expect(list.getByRole('link', { name: 'Events a', exact: true })).toHaveAttribute('href', `/admin/candidates/${ids.a}`);
    await list.getByTestId(`event-attended-rest-${event.id}`).click();
    await expect(list.getByTestId(`event-attendance-${ids.a}`)).toHaveValue('ATTENDED');
    // The person's own page reads the same mark.
    await expect.poll(async () => (await (await page.request.get(`/api/users/${ids.a}/group-sessions`)).json()).sessions.find((s: { id: string }) => s.id === event.id)?.attendance).toBe('ATTENDED');
    // A mark somebody set by hand stays.
    await expect(list.getByTestId(`event-attendance-${ids.c}`)).toHaveValue('NO_SHOW');
    await expect(list.getByTestId(`event-attended-rest-${event.id}`)).toHaveCount(0);

    // Somebody came without signing up: offered by name, recorded as present, and no longer offered.
    emails.walker = uniqueEmail('events-walker');
    ids.walker = (await seedUser(emails.walker, PASSWORD, 'MENTEE', 'Events walker', orgId)).id;
    await list.getByTestId(`event-walk-in-${event.id}`).click();
    await chooseOption(list, 'event-walk-in', { value: ids.walker, label: 'Events walker' });
    await expect(list.getByTestId(`event-attendance-${ids.walker}`)).toHaveValue('ATTENDED');
    expect((await page.request.post(`/api/events/${event.id}/walk-ins`, { data: { userId: ids.walker } })).status()).toBe(404);
    expect((await page.request.post(`/api/events/${event.id}/walk-ins`, { data: { userId: ids.otherMentor } })).status()).toBe(404);
    const held = await prisma.eventRegistration.count({ where: { eventId: event.id, state: 'REGISTERED' } });
    expect(held).toBe(4);
    expect(await prisma.notification.count({ where: { userId: ids.walker } })).toBe(0);

    // The list as a file, for the organization's own records.
    await expect(list.getByTestId('group-session-export')).toHaveAttribute('href', `/api/admin/export/group-session?event=${event.id}`);
    const file = await (await page.request.get(`/api/admin/export/group-session?event=${event.id}`)).text();
    expect(file).toMatch(/Events walker.*Attended/);
    expect(file).toContain('No-show');
    expect((await page.request.get('/api/admin/export/group-session?event=nope')).status()).toBe(404);

    await page.getByTestId(`event-copy-${event.id}`).click();
    await expect(page.getByTestId('event-title')).toHaveValue('Monthly circle');
    await expect(page.getByTestId('event-location')).toHaveValue('Room 4');
    await expect(page.getByTestId('event-starts-at')).toHaveValue('');
    await page.getByTestId('event-starts-at').fill('2036-05-06T18:00');
    await page.getByTestId('event-create-submit').click();
    await expect.poll(() => prisma.programEvent.findFirst({ where: { orgId, title: 'Monthly circle', id: { not: event.id } }, select: { durationMinutes: true, capacity: true, hostId: true } })).toEqual({ durationMinutes: 75, capacity: 8, hostId: ids.host });

    await gotoSettled(page, `/admin/candidates/${ids.a}`);
    await expect(page.getByTestId(`person-session-${event.id}`)).toContainText('Attended');
    await page.context().clearCookies();
    await signInAndSettle(page, emails.otherMentor, PASSWORD, '/mentor');
    expect((await page.request.get(`/api/users/${ids.a}/group-sessions`)).status()).toBe(404);
  });

  test('a GROUP_SESSION journey step publishes its session and invites the pair; the calendar shows it', async ({ playwright }) => {
    test.setTimeout(120_000);
    const admin = await as(playwright, 'admin');
    const mentee = await as(playwright, 'c');
    const programId = (await prisma.cohort.create({ data: { orgId, name: 'Events programme' } })).id;
    await prisma.mentorshipRelation.create({
      data: { orgId, mentorId: ids.host, menteeId: ids.c, cohortId: programId, startDate: new Date(Date.now() - 3 * 24 * 3600_000) },
    });

    // A draft session of the programme, and a step that announces it.
    const draft = await admin.post('/api/events', {
      data: { title: 'Programme kickoff', startsAt: new Date(Date.now() + 7 * 24 * 3600_000).toISOString(), timeZone: 'Europe/Berlin', capacity: 10, audience: 'MENTEES', programId, location: 'Room 1' },
    });
    expect(draft.status()).toBe(201);
    const eventId = (await draft.json()).event.id as string;
    expect((await draft.json()).event.publishedAt).toBeNull();
    // Another programme's (or no) session is refused for the step.
    const base = { anchor: 'RELATION_START', offsetDays: 1, audience: 'BOTH', action: 'GROUP_SESSION', translations: { en: 'Join the kickoff' } };
    expect((await (await admin.post(`/api/admin/programs/${programId}/journey`, { data: { ...base, eventId: 'nosuchevent1' } })).json()).code).toBe('invalid_event');
    const step = await admin.post(`/api/admin/programs/${programId}/journey`, { data: { ...base, eventId } });
    expect(step.status()).toBe(201);
    expect((await admin.patch(`/api/admin/programs/${programId}/journey`, { data: { publish: 'all' } })).status()).toBe(200);

    const sweep = await (await admin.get('/api/cron?job=program-journey')).json();
    expect(sweep.programJourney).toMatchObject({ delivered: 1 });
    const published = await prisma.programEvent.findUniqueOrThrow({ where: { id: eventId }, select: { publishedAt: true } });
    expect(published.publishedAt).not.toBeNull();
    // The mentee's invitation links to the session; the mentor is not its audience.
    const invites = await prisma.notification.findMany({ where: { userId: { in: [ids.c, ids.host] }, link: { contains: eventId } }, select: { userId: true, link: true } });
    expect(invites).toEqual([{ userId: ids.c, link: `/portal/events?event=${eventId}` }]);

    // Registered, the session is on the mentee's calendar, linked to its page.
    expect((await mentee.post(`/api/events/${eventId}/register`)).status()).toBe(201);
    const cal = (await (await mentee.get('/api/calendar-events')).json()).events as { id: string; type: string; link: string }[];
    expect(cal.find((e) => e.id === `group-${eventId}`)).toMatchObject({ type: 'group', link: `/portal/events?event=${eventId}` });
    // …and on the calendar they subscribed to, title and time only.
    const { token } = await (await mentee.post('/api/account/ics-feed')).json();
    const ics = await (await mentee.get(`/api/calendar/feed/${token}`)).text();
    expect(ics).toContain(`UID:group-${eventId}`);
    expect(ics).toContain('Programme kickoff');
    expect(ics).not.toContain('Room 1');
  });
});
