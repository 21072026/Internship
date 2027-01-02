import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

// The organisation's labels on companies: put on from a company's own page or from
// the list for several at once, and the list is filtered by them.

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('companies are tagged one by one and together, and found by their tag', async ({ page, browser }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await prisma.organization.create({ data: { name: `CoTag ${stamp}`, slug: `cotag-${stamp}` } });
  const other = await prisma.organization.create({ data: { name: `CoTag B ${stamp}`, slug: `cotag-b-${stamp}` } });
  const emails = ['admin', 'mentor', 'mentee'].map((n) => uniqueEmail(`cotag-${n}`));
  await seedUser(emails[0], 'CoTags12345', 'ADMIN', 'Tag Admin', org.id);
  const mentor = await seedUser(emails[1], 'CoTags12345', 'MENTOR', 'Tag Mentor', org.id);
  const mentee = await seedUser(emails[2], 'CoTags12345', 'MENTEE', 'Tag Mentee', org.id);
  const [acme, beta, gamma] = await Promise.all(['Acme', 'Beta', 'Gamma'].map((n) => prisma.company.create({ data: { orgId: org.id, name: `${n} ${stamp}` } })));
  const foreign = await prisma.company.create({ data: { orgId: other.id, name: `Foreign ${stamp}` } });
  const foreignTag = await prisma.tag.create({ data: { orgId: other.id, name: 'Theirs' } });
  await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: mentee.id, companyId: acme.id } });
  const ctx = await browser.newContext();

  try {
    await signInAndSettle(page, emails[0], 'CoTags12345', '/admin');

    // A new label, made where it is needed.
    await page.goto(`/admin/companies/${acme.id}`);
    await page.getByTestId('tag-editor-new').fill('Trade fair');
    await page.getByTestId('tag-editor-create').click();
    await expect.poll(() => prisma.companyTag.count({ where: { companyId: acme.id } })).toBe(1);
    const tag = await prisma.tag.findFirstOrThrow({ where: { orgId: org.id, name: 'Trade fair' } });
    await expect(page.getByTestId(`tag-chip-${tag.id}`)).toBeVisible();

    // The same label on another one, from the list.
    await page.goto('/admin/companies');
    await expect(page.getByTestId(`company-tags-${acme.id}`)).toHaveText('Trade fair');
    await page.getByTestId(`company-select-${beta.id}`).check();
    await page.getByTestId(`company-select-${acme.id}`).check();
    await page.getByTestId('companies-tag-pick').selectOption(tag.id);
    await page.getByTestId('companies-tag-add').click();
    await expect(page.getByTestId(`company-tags-${beta.id}`)).toHaveText('Trade fair');
    expect(await prisma.companyTag.count({ where: { tagId: tag.id } })).toBe(2);

    await page.getByTestId(`tag-filter-chip-${tag.id}`).click();
    await expect(page.getByTestId(`company-detail-link-${gamma.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`company-detail-link-${beta.id}`)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`tags=${tag.id}`));

    // Off again.
    await page.getByTestId(`company-select-${beta.id}`).check();
    await page.getByTestId('companies-tag-pick').selectOption(tag.id);
    await page.getByTestId('companies-tag-remove').click();
    await expect(page.getByTestId(`company-detail-link-${beta.id}`)).toHaveCount(0);

    // Another tenant's company or label is not there, and the most a company carries is 20.
    const put = (data: object) => page.request.put('/api/companies/tags', { data: { tagId: tag.id, action: 'add', ...data } });
    expect((await put({ companyIds: [foreign.id] })).status()).toBe(404);
    expect((await put({ companyIds: [acme.id], tagId: foreignTag.id })).status()).toBe(404);
    for (let i = 0; i < 20; i++) await prisma.companyTag.create({ data: { company: { connect: { id: gamma.id } }, tag: { create: { orgId: org.id, name: `T${i}` } } } });
    expect(await (await put({ companyIds: [beta.id, gamma.id] })).json()).toEqual({ changed: 1, atLimit: 1 });

    // Folding one label into another keeps it on every company, once.
    const fair = await prisma.tag.create({ data: { orgId: org.id, name: 'trade-fair', companies: { create: [{ companyId: acme.id }, { companyId: gamma.id }] } } });
    await page.goto('/admin/tags');
    await expect(page.getByTestId(`tag-companies-${fair.id}`)).toHaveText('2');
    await page.getByTestId(`tag-merge-${fair.id}`).click();
    await page.getByTestId('tag-merge-target').selectOption(tag.id);
    await page.getByTestId('tag-merge-confirm').click();
    await expect(page.getByTestId(`tag-companies-${tag.id}`)).toHaveText('3');

    // A mentor reads the company of their mentee, not the administration's labels on it.
    const theirs = await ctx.newPage();
    await signInAndSettle(theirs, emails[1], 'CoTags12345', '/mentor');
    const seen = (await (await theirs.request.get(`/api/companies?tags=${foreignTag.id}`)).json()).companies;
    expect(seen.map((c: { id: string }) => c.id)).toEqual([acme.id]);
    expect(seen[0]).not.toHaveProperty('tags');
    expect((await theirs.request.put('/api/companies/tags', { data: { companyIds: [acme.id], tagId: tag.id, action: 'remove' } })).status()).toBe(403);
  } finally {
    await ctx.close();
    for (const e of emails) await cleanupByEmail(e);
    await prisma.company.deleteMany({ where: { orgId: { in: [org.id, other.id] } } });
    await prisma.organization.deleteMany({ where: { id: { in: [org.id, other.id] } } });
  }
});
