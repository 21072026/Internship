import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser, asHost, MARKETING_HOST } from './helpers/auth';

test.afterAll(async () => {
  await prisma.$disconnect();
});

const PW = 'AdminPass123!';

test('the global search finds roles, cohorts and campaigns, and only its own organization\'s (#4837)', async ({ page }) => {
  const stamp = Date.now();
  const word = `Zirkon${stamp}`;
  const email = uniqueEmail('fal-admin');
  const [org, other] = await Promise.all(['a', 'b'].map((s) => prisma.organization.create({ data: { name: `FAL ${s} ${stamp}`, slug: `fal-${s}-${stamp}` } })));
  try {
    await seedUser(email, PW, 'ADMIN', 'Find Admin', org.id);
    const made = async (orgId: string) => {
      const company = await prisma.company.create({ data: { orgId, name: `Plain Co ${orgId}` } });
      return {
        requisition: await prisma.requisition.create({ data: { orgId, companyId: company.id, title: `${word} role`, status: 'OPEN', openings: 1 } }),
        cohort: await prisma.cohort.create({ data: { orgId, name: `${word} cohort` } }),
      };
    };
    const mine = await made(org.id);
    await made(other.id);
    await signInAsFreshUser(page, email, PW, '/admin');

    const found = (await (await page.request.get(`/api/search?q=${word}`)).json()) as { records: { id: string; kind: string }[] };
    expect(found.records.map((r) => [r.kind, r.id])).toEqual([['requisition', mine.requisition.id], ['cohort', mine.cohort.id]]);

    await page.getByTestId('global-search-input').fill(word);
    await page.getByTestId(`global-search-option-requisition-${mine.requisition.id}`).click();
    await page.waitForURL(`**/admin/requisitions/${mine.requisition.id}`);

    await page.getByTestId('global-search-input').fill(word);
    await page.getByTestId(`global-search-option-cohort-${mine.cohort.id}`).click();
    await page.waitForURL(/\/admin\/cohorts\?search=/);
    await expect(page.getByTestId('cohort-search')).toHaveValue(`${word} cohort`);
  } finally {
    const orgs = { orgId: { in: [org.id, other.id] } };
    await prisma.requisition.deleteMany({ where: orgs });
    await prisma.cohort.deleteMany({ where: orgs });
    await prisma.company.deleteMany({ where: orgs });
    await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: { in: [org.id, other.id] } } });
  }
});

test('a rep found in a sales organization opens the user list, not a page that is closed there', async ({ page }) => {
  const stamp = Date.now();
  const emails = [uniqueEmail('fal-sadmin'), uniqueEmail('fal-rep')];
  const org = await prisma.organization.create({ data: { name: `FAL sales ${stamp}`, slug: `fal-sales-${stamp}`, vertical: 'MARKETING' } });
  try {
    await seedUser(emails[0], PW, 'ADMIN', 'Sales Admin', org.id);
    const rep = await seedUser(emails[1], PW, 'MENTOR', `Repzilla ${stamp}`, org.id);
    const campaign = await prisma.postCampaign.create({ data: { orgId: org.id, name: `Repzilla letters ${stamp}`, dataSource: 'test', balancingNote: 'test', letterBody: 'test', code: `fal-${stamp}` } });
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
    await signInAsFreshUser(page, emails[0], PW, '/admin');
    const found = (await (await page.request.get(`/api/search?q=Repzilla`)).json()) as { users: { id: string; href: string }[]; records: { id: string; href: string }[] };
    const href = found.users.find((u) => u.id === rep.id)!.href;
    expect(href).toMatch(/^\/admin\/users\?search=/);
    expect(found.records.map((r) => r.href)).toEqual([`/admin/acquisition/${campaign.id}`]);
    await page.goto(href);
    await expect(page.getByTestId(`user-actions-${rep.id}`)).toBeVisible();
    await page.goto(`/admin/acquisition/${campaign.id}`);
    await expect(page.getByRole('heading', { name: 'Page not found' })).toHaveCount(0);
  } finally {
    await prisma.postCampaign.deleteMany({ where: { orgId: org.id } });
    for (const e of emails) await cleanupByEmail(e);
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});

test('a mentor who deletes their account is told first whose records go with it', async ({ page }) => {
  const emails = [uniqueEmail('fal-mentor'), uniqueEmail('fal-mentee')];
  const mentor = await seedUser(emails[0], PW, 'MENTOR', 'Leaving Mentor');
  const mentee = await seedUser(emails[1], PW, 'MENTEE', 'Staying Mentee');
  await prisma.mentorshipRelation.create({ data: { orgId: mentor.orgId, mentorId: mentor.id, menteeId: mentee.id } });
  try {
    await signInAsFreshUser(page, emails[0], PW, '/mentor');
    await page.goto('/account');
    const card = page.getByTestId('delete-account-card');
    await card.getByRole('button', { name: 'Delete my account' }).click();
    await card.locator('#delete-current-password').fill(PW);
    await card.getByRole('button', { name: 'Yes, delete' }).click();
    await expect(page.getByTestId('delete-mentees-left')).toContainText('1 active mentee');
    expect(await prisma.user.count({ where: { id: mentor.id } })).toBe(1);

    await card.getByRole('button', { name: 'Delete anyway' }).click();
    await expect.poll(() => prisma.user.count({ where: { id: mentor.id } })).toBe(0);
    expect(await prisma.user.count({ where: { id: mentee.id } })).toBe(1);
  } finally {
    for (const e of emails) await cleanupByEmail(e);
  }
});
