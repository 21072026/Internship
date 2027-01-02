import { test, expect } from '@playwright/test';
import { prisma, seedUser, setOrgFeature, cleanupByEmail, uniqueEmail } from './helpers/db';
import { openNewItem } from './helpers/newItem';
import { signInAndSettle } from './helpers/auth';

// The organisation's own attributes are read and filled in on the page of the
// person or the company they are about.

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('an attribute is filled in on a person and on a company', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await prisma.organization.create({ data: { name: `RecAttr ${stamp}`, slug: `recattr-${stamp}` } });
  const other = await prisma.organization.create({ data: { name: `RecAttr B ${stamp}`, slug: `recattr-b-${stamp}` } });
  const emails = ['admin', 'mentor', 'mentee', 'foreign'].map((n) => uniqueEmail(`ra-${n}`));
  await seedUser(emails[0], 'RecAttr12345', 'ADMIN', 'Attr Admin', org.id);
  const mentor = await seedUser(emails[1], 'RecAttr12345', 'MENTOR', 'Attr Mentor', org.id);
  const mentee = await seedUser(emails[2], 'RecAttr12345', 'MENTEE', 'Attr Mentee', org.id);
  const stranger = await seedUser(emails[3], 'RecAttr12345', 'MENTEE', 'Attr Stranger', other.id);
  const company = await prisma.company.create({ data: { orgId: org.id, name: `Acme ${stamp}` } });
  const foreign = await prisma.company.create({ data: { orgId: other.id, name: `Foreign ${stamp}` } });
  const attribute = (key: string, type: string, sortOrder: number, options?: string[]) =>
    prisma.orgAttribute.create({ data: { orgId: org.id, key, labelEn: key[0].toUpperCase() + key.slice(1), labelTr: '', labelDe: '', type, options, sortOrder } });
  const level = await attribute('level', 'SELECT', 0, ['Junior', 'Senior']);
  const joined = await attribute('joined', 'DATE', 1);
  await attribute('score', 'NUMBER', 2);
  const theirs = await prisma.orgAttribute.create({ data: { orgId: other.id, key: 'level', labelEn: 'Level', labelTr: '', labelDe: '', type: 'TEXT' } });
  const ctx = await browser.newContext();
  await setOrgFeature(org.id, 'REPORT_EXPORT', true);

  try {
    await signInAndSettle(page, emails[0], 'RecAttr12345', '/admin');
    for (const [person, url] of [[mentee, `/admin/candidates/${mentee.id}`], [mentor, `/admin/mentors/${mentor.id}`]] as const) {
      await page.goto(url);
      const card = page.getByTestId('record-attributes');
      await card.getByTestId('record-attributes-edit').click();
      await card.getByTestId('record-attribute-level-input').selectOption('Senior');
      await card.getByTestId('record-attribute-joined-input').fill('2036-03-01');
      await card.getByTestId('record-attribute-score-input').fill('many');
      await card.getByTestId('record-attributes-save').click();
      await expect(card.getByText('Enter a number.')).toBeVisible();
      expect(await prisma.userAttributeValue.count({ where: { userId: person.id } })).toBe(0);
      await card.getByTestId('record-attribute-score-input').fill('7,5');
      await card.getByTestId('record-attributes-save').click();
      await expect(card.getByTestId('record-attribute-level')).toContainText('Senior');
      await expect(card.getByTestId('record-attribute-score')).toContainText('7.5');
    }

    // The list is narrowed to one value, and the address says so.
    await page.goto('/admin/candidates');
    await page.getByTestId('attribute-filter').selectOption('level:Junior');
    await expect(page.getByTestId('candidates-desktop-list')).toHaveCount(0);
    await page.getByTestId('attribute-filter').selectOption('level:Senior');
    await expect(page.getByTestId(`candidate-card-${mentee.id}`)).toBeVisible();
    await expect(page).toHaveURL(/attr=level%3ASenior/);
    await prisma.userAttributeValue.updateMany({ where: { userId: mentor.id, attributeId: level.id }, data: { value: 'Junior' } });
    const mentorFile = async (attr: string) => (await (await page.request.get(`/api/admin/export/mentors?attr=${attr}`)).text());
    expect(await mentorFile('level:Junior')).toMatch(/Level[^]*Junior/);
    expect(await mentorFile('level:Senior')).not.toContain('Junior');
    // The board narrows by it and by a tag, and only an administrator can ask.
    await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: mentee.id } });
    const tag = await prisma.tag.create({ data: { orgId: org.id, name: 'Night shift', users: { create: { userId: mentee.id } } } });
    await page.goto('/admin/board');
    const onBoard = page.getByText('Attr Mentee');
    await expect(onBoard.first()).toBeVisible();
    await page.getByTestId('attribute-filter').selectOption('level:Junior');
    await expect(onBoard).toHaveCount(0);
    await page.getByTestId('attribute-filter').selectOption('level:Senior');
    await page.getByTestId('board-tag-filter').selectOption(tag.id);
    await expect(onBoard.first()).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`tag=${tag.id}`));
    // A mentor carries tags too: put on at the mentor's page, and the list narrows by them.
    await page.goto(`/admin/mentors/${mentor.id}`);
    await page.getByTestId('tag-editor').getByRole('combobox').selectOption({ label: 'Night shift' });
    await expect.poll(() => prisma.userTag.count({ where: { userId: mentor.id } })).toBe(1);
    await page.goto('/admin/mentors');
    await page.getByTestId('mentors-tag').selectOption(tag.id);
    await expect(page.getByTestId(`mentor-tags-${mentor.id}`)).toContainText('Night shift');
    await expect(page).toHaveURL(new RegExp(`tag=${tag.id}`));
    await page.goto('/admin/candidates?attr=level%3ASenior');
    // And it is a column of the table for whoever wants it.
    await page.getByTestId('list-view-table').click();
    await page.getByTestId('list-columns').click();
    await page.getByTestId('list-column-attr:level').check();
    await expect(page.getByRole('row').filter({ hasText: 'Senior' })).toHaveCount(1);

    // A value the list lost stays while something else is changed; an emptied one goes.
    await prisma.orgAttribute.update({ where: { id: level.id }, data: { options: ['Junior'] } });
    const people = `/api/admin/people/${mentee.id}/attributes`;
    expect((await page.request.put(people, { data: { values: { [level.id]: 'Senior', [joined.id]: '' } } })).status()).toBe(200);
    expect((await prisma.userAttributeValue.findMany({ where: { userId: mentee.id }, select: { value: true }, orderBy: { value: 'asc' } })).map((v) => v.value)).toEqual(['7.5', 'Senior']);
    expect((await page.request.put(people, { data: { values: { [level.id]: 'Other' } } })).status()).toBe(400);
    expect((await page.request.put(people, { data: { values: { [theirs.id]: 'x' } } })).status()).toBe(400);
    expect((await page.request.get(`/api/admin/people/${stranger.id}/attributes`)).status()).toBe(404);
    expect((await page.request.get(`/api/admin/companies/${foreign.id}/attributes`)).status()).toBe(404);

    // One for companies: made on the settings page, never a report dimension.
    await page.goto('/admin/attributes');
    await openNewItem(page);
    await page.getByTestId('new-attribute-label-en').fill('Region');
    await page.getByTestId('new-attribute-target').selectOption('COMPANY');
    await page.getByTestId('new-attribute-type').selectOption('TEXT');
    await expect(page.getByTestId('new-attribute-segmentable')).toHaveCount(0);
    await page.getByTestId('create-attribute').click();
    await expect(page.getByTestId('attribute-region-count')).toHaveText('0 companies with a value');
    expect(await prisma.orgAttribute.findFirstOrThrow({ where: { orgId: org.id, key: 'region' } })).toMatchObject({ appliesTo: 'COMPANY', isSegmentable: false });

    await page.goto(`/admin/companies/${company.id}`);
    const card = page.getByTestId('record-attributes');
    await expect(card.getByTestId('record-attribute-level')).toHaveCount(0);
    await card.getByTestId('record-attributes-edit').click();
    await card.getByTestId('record-attribute-region-input').fill('North');
    await card.getByTestId('record-attributes-save').click();
    await expect(card.getByTestId('record-attribute-region')).toContainText('North');
    const found = async (attr: string) => (await (await page.request.get(`/api/companies?attr=${attr}`)).json()).total;
    expect([await found('region:North'), await found('region:South'), await found('nonsense')]).toEqual([1, 0, 1]);
    // A company's attribute is not one of a person.
    const region = await prisma.orgAttribute.findFirstOrThrow({ where: { orgId: org.id, key: 'region' } });
    expect((await page.request.put(people, { data: { values: { [region.id]: 'North' } } })).status()).toBe(400);

    // Many at once, by file, each company by its name.
    await page.goto('/admin/attributes');
    await openNewItem(page, 'company-attribute-import');
    await page.getByTestId('company-attribute-import-text').fill(`company,region\n${company.name},South\nNobody We Know,West`);
    await page.getByTestId('company-attribute-import-preview').click();
    await expect(page.getByTestId('company-attribute-import-issues')).toContainText('no company with this name');
    await page.getByTestId('company-attribute-import-apply').click();
    await expect(page.getByTestId('company-attribute-import-report')).toContainText('Imported');
    expect((await prisma.companyAttributeValue.findMany({ where: { orgId: org.id }, select: { companyId: true, value: true } }))).toEqual([{ companyId: company.id, value: 'South' }]);

    // The ticked rows of a list, in one step.
    await page.goto('/admin/companies');
    await page.getByTestId('companies-select-all').check();
    await page.getByTestId('bulk-attribute').selectOption({ label: 'Region' });
    await page.getByTestId('bulk-attribute-value').fill('West');
    await page.getByTestId('bulk-attribute-set').click();
    await expect(page.getByText('Set on 1.')).toBeVisible();
    const many = (data: object, query = '') => page.request.put(`/api/admin/attributes/values${query}`, { data });
    expect((await prisma.companyAttributeValue.findMany({ where: { orgId: org.id } })).map((v) => v.value)).toEqual(['West']);
    expect(await (await many({ ids: [mentee.id, mentor.id, stranger.id], attributeId: level.id, value: 'Junior' })).json()).toEqual({ changed: 1 });
    expect(await prisma.userAttributeValue.count({ where: { userId: stranger.id } })).toBe(0);
    expect((await many({ ids: [mentee.id], attributeId: level.id, value: 'Other' })).status()).toBe(400);
    expect((await many({ ids: [mentee.id], attributeId: region.id, value: 'West' })).status()).toBe(400);
    expect(await (await many({ ids: [company.id], attributeId: region.id, value: '' }, '?target=COMPANY')).json()).toEqual({ changed: 1 });
    expect(await prisma.companyAttributeValue.count({ where: { orgId: org.id } })).toBe(0);

    // A number kept as free text finds its record, in the search box and in the list.
    await many({ ids: [company.id], attributeId: region.id, value: 'V-2036/17' }, '?target=COMPANY');
    await prisma.company.update({ where: { id: company.id }, data: { contactName: 'Kim Beispiel' } });
    const box = (await (await page.request.get('/api/search?q=V-2036')).json()).companies;
    expect(box).toMatchObject([{ id: company.id, contact: 'V-2036/17' }]);
    await prisma.companyTag.create({ data: { companyId: company.id, tagId: tag.id } });
    expect(await (await page.request.get(`/api/companies/${company.id}/export`)).json()).toMatchObject({ attributes: [{ key: 'region', value: 'V-2036/17' }], tags: [{ name: 'Night shift' }], todos: [] });
    for (const q of ['2036/17', 'kim beispiel']) expect((await (await page.request.get(`/api/companies?search=${encodeURIComponent(q)}`)).json()).total).toBe(1);

    const mentorPage = await ctx.newPage();
    await signInAndSettle(mentorPage, emails[1], 'RecAttr12345', '/mentor');
    expect((await mentorPage.request.get(people)).status()).toBe(403);
    expect((await mentorPage.request.get(`/api/admin/companies/${company.id}/attributes`)).status()).toBe(403);
  } finally {
    await ctx.close();
    for (const e of emails) await cleanupByEmail(e);
    await prisma.company.deleteMany({ where: { orgId: { in: [org.id, other.id] } } });
    await prisma.organization.deleteMany({ where: { id: { in: [org.id, other.id] } } });
  }
});
