import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// The pairs waiting for somebody, on the mentorship list (#4982): the same sets
// the candidates list names so, for administrators only.

const PASSWORD = 'PairAttention123';
const DAY = 86_400_000;

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('the mentorship list shows last contact and follow-up, and finds the pairs waiting', async ({ page, browser }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await prisma.organization.create({ data: { name: `Pair Attention ${stamp}`, slug: `patt-${stamp}` } });
  const names = ['Late', 'Planned', 'Fresh', 'Pooled', 'Ended'];
  const admin = uniqueEmail('patt-admin');
  const mentorMail = uniqueEmail('patt-mentor');
  const mails = names.map((n) => uniqueEmail(`patt-${n.toLowerCase()}`));
  try {
    await seedUser(admin, PASSWORD, 'ADMIN', 'Attention Admin', org.id);
    const mentor = await seedUser(mentorMail, PASSWORD, 'MENTOR', 'Attention Mentor', org.id);
    const ids: Record<string, string> = {};
    for (const [i, name] of names.entries()) {
      const mentee = await seedUser(mails[i], PASSWORD, 'MENTEE', `${name} Pair`, org.id);
      if (name === 'Pooled') await prisma.user.update({ where: { id: mentee.id }, data: { reEngageAt: new Date(Date.now() + 60 * DAY) } });
      const day = name === 'Late' ? -3 : name === 'Planned' ? 5 : null;
      ids[name] = (await prisma.mentorshipRelation.create({
        data: {
          orgId: org.id, mentorId: mentor.id, menteeId: mentee.id, startDate: new Date(Date.now() - 90 * DAY),
          expectedEndDate: name === 'Late' ? new Date(Date.now() - 4 * DAY) : name === 'Planned' ? new Date(Date.now() + 3 * DAY) : name === 'Fresh' ? new Date(Date.now() + 200 * DAY) : name === 'Ended' ? new Date(Date.now() - 9 * DAY) : null,
          nextActionAt: day === null ? null : new Date(Date.now() + day * DAY),
          ...(name === 'Ended' ? { status: 'COMPLETED' as const, lifecycleState: 'COMPLETED' as const, completedAt: new Date() } : {}),
        },
      })).id;
    }
    await prisma.interactionLog.create({ data: { relationId: ids.Fresh, type: 'Meeting', notes: 'Spoke', date: new Date() } });

    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await expect(page.getByTestId('dashboard-ending')).toContainText('2');
    await expect(page.getByTestId('dashboard-ending')).toHaveAttribute('href', '/admin/mentorship?attention=ending');
    await page.goto('/admin/mentorship');
    const rows = page.locator('[data-testid^="mentorship-row-"]');
    await expect(rows).toHaveCount(5);
    await expect(page.getByTestId(`mentorship-last-contact-${ids.Late}`)).toContainText('Not yet');
    await expect(page.getByTestId(`mentorship-last-contact-${ids.Fresh}`).locator('time')).toBeVisible();
    await expect(page.getByTestId(`mentorship-row-${ids.Late}`).getByTestId('follow-up-status')).toBeVisible();
    await expect(page.getByTestId(`mentorship-last-contact-${ids.Ended}`)).toHaveCount(0);

    const shown = async (value: string, expected: string[]) => {
      await page.getByTestId('mentorship-attention-filter').selectOption(value);
      await expect(rows).toHaveCount(expected.length);
      for (const name of expected) await expect(page.getByTestId(`mentorship-row-${ids[name]}`)).toBeVisible();
    };
    await shown('follow-up-late', ['Late']);
    await shown('no-follow-up', ['Fresh', 'Pooled']);
    await shown('quiet', ['Late', 'Planned']);
    await expect(page).toHaveURL(/attention=quiet/);

    // The agreed end is near or has passed: extended here, the pair leaves the list.
    await shown('ending', ['Late', 'Planned']);
    await expect(page.getByTestId('mentorship-sort')).toHaveValue('due');
    await expect(rows.first()).toHaveAttribute('data-testid', `mentorship-row-${ids.Late}`);
    await expect(page.getByTestId(`mentorship-end-${ids.Late}`)).toContainText('End date passed');
    await page.getByTestId(`mentorship-extend-${ids.Late}`).click();
    await expect(rows).toHaveCount(1);
    const extended = await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: ids.Late } });
    expect(extended.durationExtendedCount).toBe(1);
    expect(extended.expectedEndDate!.getTime()).toBeGreaterThan(Date.now() + 14 * DAY);
    // Evaluations past their day and unwritten; one to come and one written are not.
    await prisma.evaluationDue.createMany({
      data: [
        { orgId: org.id, relationId: ids.Fresh, type: 'INTERIM', dueAt: new Date(Date.now() - 20 * DAY), remindersSent: 2 },
        { orgId: org.id, relationId: ids.Fresh, type: 'FINAL', dueAt: new Date(Date.now() + 20 * DAY) },
        { orgId: org.id, relationId: ids.Planned, type: 'INTERIM', dueAt: new Date(Date.now() - 20 * DAY), completedAt: new Date() },
      ],
    });
    await page.goto('/admin');
    await expect(page.getByTestId('dashboard-evaluation-due')).toContainText('1');
    await page.getByTestId('dashboard-evaluation-due').click();
    await page.waitForURL(/attention=evaluation-due/);
    await expect(rows).toHaveCount(1);
    await expect(page.getByTestId(`mentorship-evaluation-${ids.Fresh}`)).toHaveCount(1);
    await expect(page.getByTestId(`mentorship-evaluation-${ids.Fresh}`)).toContainText('Interim evaluation');
    await page.getByTestId(`mentorship-evaluation-${ids.Fresh}`).click();
    await page.waitForURL(/#evaluations$/);

    expect((await page.request.get('/api/mentorship?attention=nonsense')).status()).toBe(400);

    // The owner's own list takes no such question: the answer is not narrowed.
    const mentorPage = await (await browser.newContext()).newPage();
    await signInAndSettle(mentorPage, mentorMail, PASSWORD, '/mentor');
    const own = await (await mentorPage.request.get('/api/mentorship?attention=follow-up-late')).json();
    expect(own.relations).toHaveLength(5);
  } finally {
    await prisma.interactionLog.deleteMany({ where: { relation: { orgId: org.id } } }).catch(() => {});
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    for (const mail of [admin, mentorMail, ...mails]) await cleanupByEmail(mail);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});
