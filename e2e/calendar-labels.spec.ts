import { randomUUID } from 'node:crypto';
import { test, expect, request as playwrightRequest } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInViaApi } from './helpers/auth';

// #4282 — what a calendar item says: the other person, the stage by its name,
// and a link the reader can open.

const PW = 'CalendarLabels1!';
type Item = { id: string; type: string; title: string; who: string; link: string | null };

test.afterAll(async () => { await prisma.$disconnect(); });

test('a mentee reads the mentor and the stage name, a mentor lands on their own page for the pair', async () => {
  const mentorEmail = uniqueEmail('callabel-mentor');
  const menteeEmail = uniqueEmail('callabel-mentee');
  const mentor = await seedUser(mentorEmail, PW, 'MENTOR', 'Label Mentor');
  const mentee = await seedUser(menteeEmail, PW, 'MENTEE', 'Label Mentee');
  const at = new Date(Date.now() + 86_400_000);
  const rel = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id, stageDeadline: at } });
  const meeting = await prisma.meeting.create({ data: { relationId: rel.id, title: 'Label call', scheduledAt: at, rsvpToken: randomUUID(), createdById: mentor.id } });

  const itemsOf = async (email: string, locale: string) => {
    const ctx = await playwrightRequest.newContext({ baseURL: test.info().project.use.baseURL });
    try {
      expect((await signInViaApi(ctx, email, PW)).ok).toBe(true);
      const res = await ctx.get('/api/calendar-events', { headers: { 'accept-language': locale } });
      expect(res.ok()).toBe(true);
      const events = ((await res.json()) as { events: Item[] }).events;
      return { call: events.find((e) => e.id === `meeting-${meeting.id}`)!, deadline: events.find((e) => e.id === `deadline-${rel.id}`)! };
    } finally {
      await ctx.dispose();
    }
  };

  try {
    const forMentee = await itemsOf(menteeEmail, 'en');
    expect(forMentee.call.who).toBe('Label Mentor');
    expect(forMentee.deadline.who).toMatch(/First contact/);
    expect(forMentee.deadline.link).toBe('/portal/journey');

    const forMentor = await itemsOf(mentorEmail, 'en');
    expect(forMentor.call.who).toBe('Label Mentee');
    expect(forMentor.deadline.who).toBe('Label Mentee');
    expect(forMentor.deadline.title).toMatch(/First contact/);
    expect(forMentor.deadline.link).toBe(`/mentor/mentees/${rel.id}`);
  } finally {
    await prisma.meeting.deleteMany({ where: { relationId: rel.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { id: rel.id } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(mentorEmail);
  }
});
