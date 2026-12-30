import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { freshIp } from './helpers/rateLimit';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a user can export their own data', async ({ page }) => {
  const email = uniqueEmail('exp');
  await seedUser(email, 'ExportPass123', 'MENTEE', 'Export Me');
  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'ExportPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });

    const res = await page.request.get('/api/account/export');
    expect(res.ok()).toBeTruthy();
    expect(res.headers()['content-type']).toContain('application/json');
    const data = await res.json();
    expect(data.user.email).toBe(email);
    expect(data.exportedAt).toBeTruthy();
  } finally {
    await cleanupByEmail(email);
  }
});

test('the export holds what the person wrote and leaves out what is not theirs', async ({ page }) => {
  const email = uniqueEmail('expall');
  const mentorEmail = uniqueEmail('expmentor');
  const mentee = await seedUser(email, 'ExportPass123', 'MENTEE', 'Export All');
  const mentor = await seedUser(mentorEmail, 'ExportPass123', 'MENTOR', 'Export Mentor');
  try {
    const relation = await prisma.mentorshipRelation.create({
      data: { mentorId: mentor.id, menteeId: mentee.id, orgId: mentee.orgId, nextActionNote: 'mentor follow-up line' },
    });
    const relationId = relation.id;
    await prisma.message.createMany({
      data: [
        { relationId, senderId: mentee.id, body: 'my own message' },
        { relationId, senderId: mentor.id, body: 'the mentor wrote this' },
        { relationId, senderId: mentee.id, body: 'deleted text', deletedForEveryoneAt: new Date() },
      ],
    });
    await prisma.goal.createMany({
      data: [
        { relationId, title: 'shared goal', createdById: mentor.id },
        { relationId, title: 'mentee private goal', createdById: mentee.id, visibility: 'PRIVATE' },
        { relationId, title: 'mentor private goal', createdById: mentor.id, visibility: 'PRIVATE' },
      ],
    });
    await prisma.personalNote.createMany({
      data: [
        { userId: mentee.id, body: 'mentee private note' },
        { userId: mentor.id, body: 'mentor private note' },
      ],
    });
    await prisma.relationNote.create({ data: { relationId, authorId: mentor.id, body: 'mentor note on the pair' } });
    await prisma.userConsent.create({ data: { userId: mentee.id, type: 'PRIVACY_POLICY', version: '1', grantedAt: new Date() } });
    await prisma.document.create({
      data: {
        ownerId: mentee.id, uploaderId: mentee.id, title: 'My certificate', filename: 'cert.pdf',
        contentType: 'application/pdf', size: 3, data: Buffer.from('pdf'),
      },
    });

    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'ExportPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });

    const res = await page.request.get('/api/account/export');
    expect(res.status()).toBe(200);
    const text = await res.text();
    const data = JSON.parse(text);

    expect(data.messagesSent.map((m: { body: string }) => m.body)).toEqual(['my own message']);
    expect(data.goals.map((g: { title: string }) => g.title).sort()).toEqual(['mentee private goal', 'shared goal']);
    expect(data.notes.personal.map((n: { body: string }) => n.body)).toEqual(['mentee private note']);
    expect(data.consents).toHaveLength(1);
    expect(data.files.documents[0]).toMatchObject({ title: 'My certificate', filename: 'cert.pdf' });
    expect(data.files.documents[0].data).toBeUndefined();
    expect(data.mentorships.asMentee[0].mentor.fullName).toBe('Export Mentor');

    for (const notTheirs of [
      'the mentor wrote this', 'deleted text', 'mentor private goal', 'mentor private note',
      'mentor note on the pair', 'mentor follow-up line',
    ]) {
      expect(text, notTheirs).not.toContain(notTheirs);
    }
  } finally {
    await cleanupByEmail(email);
    await cleanupByEmail(mentorEmail);
  }
});

test('registration records consent and the privacy page is public', async ({ page }) => {
  const email = uniqueEmail('consent');
  try {
    const res = await page.request.post('/api/register', {
      headers: freshIp('register privacy'),
      data: { email, password: 'ConsentPass123', fullName: 'Consent User' },
    });
    expect(res.ok()).toBeTruthy();
    const user = await prisma.user.findFirst({ where: { email } });
    expect(user?.consentAt).not.toBeNull();

    await page.goto('/privacy');
    await expect(page.getByRole('heading', { name: /Privacy/i })).toBeVisible({ timeout: 10_000 });
  } finally {
    await cleanupByEmail(email);
  }
});
