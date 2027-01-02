import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

// Saved views on lists, server-side (#1900). Two admins of one org, one
// admin of another.
//   • save → share → read as the second admin; a PRIVATE view stays private;
//   • PATCH/DELETE of a colleague's view is 403 from the API, another tenant's 404;
//   • this browser's old localStorage presets move up once, then the key is gone.

const PW = 'SavedViews123!';

test.describe('saved views', () => {
  const stamp = `${Date.now()}`;
  const adminA = uniqueEmail('sv2-a');
  const adminB = uniqueEmail('sv2-b');
  const outsider = uniqueEmail('sv2-out');
  const mentor = uniqueEmail('sv2-mentor');
  let orgId = '';
  let otherOrgId = '';

  test.beforeAll(async () => {
    orgId = (await prisma.organization.create({ data: { name: `SV2 Org ${stamp}`, slug: `sv2-${stamp}` } })).id;
    otherOrgId = (await prisma.organization.create({ data: { name: `SV2 Other ${stamp}`, slug: `sv2-other-${stamp}` } })).id;
    await seedUser(adminA, PW, 'ADMIN', `SV2 Admin A ${stamp}`, orgId);
    await seedUser(adminB, PW, 'ADMIN', `SV2 Admin B ${stamp}`, orgId);
    await seedUser(outsider, PW, 'ADMIN', `SV2 Outsider ${stamp}`, otherOrgId);
    await seedUser(mentor, PW, 'MENTOR', `SV2 Mentor ${stamp}`, orgId);
  });

  test.afterAll(async () => {
    await prisma.savedView.deleteMany({ where: { orgId: { in: [orgId, otherOrgId] } } });
    for (const email of [adminA, adminB, outsider, mentor]) await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } });
    await prisma.$disconnect();
  });

  test('a shared view reaches the second admin, a private one does not, and only the author may change either', async ({ browser }) => {
    const a = await (await browser.newContext()).newPage();
    await signInAndSettle(a, adminA, PW, '/admin');
    // Saved through the dialog, shared with the team.
    await a.goto('/admin/users');
    await a.getByTestId('users-search').fill('mentor-lead');
    await a.getByTestId('saved-views-save').click();
    await a.getByTestId('saved-views-name').fill('Mentor leads');
    await a.getByTestId('saved-views-share').check();
    await a.getByTestId('saved-views-confirm').click();
    await expect(a.getByRole('button', { name: 'Mentor leads', exact: true })).toBeVisible();
    // And one private view through the API.
    const priv = await a.request.post('/api/admin/saved-views', { data: { surface: 'users', name: 'Only mine', filters: { search: 'x' } } });
    expect(priv.status()).toBe(201);
    const privateId = (await priv.json()).view.id;
    const shared = (await (await a.request.get('/api/admin/saved-views?surface=users')).json()).views.find((v: { name: string }) => v.name === 'Mentor leads');
    expect(shared).toMatchObject({ visibility: 'ORG', mine: true, filters: { search: 'mentor-lead', filter: 'ALL', statusView: 'ACTIVE' } });

    const b = await (await browser.newContext()).newPage();
    await signInAndSettle(b, adminB, PW, '/admin');
    const seen = (await (await b.request.get('/api/admin/saved-views?surface=users')).json()).views;
    expect(seen.map((v: { name: string }) => v.name)).toEqual(['Mentor leads']);
    expect(seen[0]).toMatchObject({ mine: false, author: `SV2 Admin A ${stamp}` });
    // Reading is not writing: 403 from the handler, for the shared view and the private one.
    for (const id of [shared.id, privateId]) {
      expect((await b.request.patch(`/api/admin/saved-views/${id}`, { data: { name: 'Hijacked' } })).status()).toBe(403);
      expect((await b.request.delete(`/api/admin/saved-views/${id}`)).status()).toBe(403);
    }
    // In the list: the chip applies the filter, and offers no remove button.
    await b.goto('/admin/users');
    await expect(b.getByTestId(`saved-view-remove-${shared.id}`)).toHaveCount(0);
    await b.getByRole('button', { name: 'Mentor leads', exact: true }).click();
    await expect(b.getByTestId('users-search')).toHaveValue('mentor-lead');

    // Another tenant sees nothing and cannot reach it.
    const o = await (await browser.newContext()).newPage();
    await signInAndSettle(o, outsider, PW, '/admin');
    expect((await (await o.request.get('/api/admin/saved-views?surface=users')).json()).views).toEqual([]);
    expect((await o.request.patch(`/api/admin/saved-views/${shared.id}`, { data: { name: 'x' } })).status()).toBe(404);

    // The author may rename, unshare and delete.
    expect((await a.request.patch(`/api/admin/saved-views/${shared.id}`, { data: { visibility: 'PRIVATE' } })).status()).toBe(200);
    expect((await (await b.request.get('/api/admin/saved-views?surface=users')).json()).views).toEqual([]);
    expect((await a.request.delete(`/api/admin/saved-views/${privateId}`)).status()).toBe(200);
  });

  test('the open view is marked, and its author gives it another name and the filters set now', async ({ page }) => {
    const me = await prisma.user.findFirstOrThrow({ where: { email: adminB } });
    const make = (name: string, search: string) =>
      prisma.savedView.create({ data: { orgId, surface: 'mentors', name, filters: { search, statusView: 'ACTIVE' }, createdById: me.id } });
    const [one] = await Promise.all([make('First', 'aaa'), make('Second', 'bbb')]);
    await signInAndSettle(page, adminB, PW, '/admin');
    await page.goto('/admin/mentors');
    const chip = (name: string) => page.getByRole('button', { name, exact: true });
    await expect(chip('First')).toHaveAttribute('aria-pressed', 'false');
    await chip('First').click();
    await expect(chip('First')).toHaveAttribute('aria-pressed', 'true');
    await expect(chip('Second')).toHaveAttribute('aria-pressed', 'false');

    // The filters stand as saved, so there is nothing to take over.
    await page.getByTestId(`saved-view-edit-${one.id}`).click();
    await expect(page.getByTestId('saved-views-name')).toHaveValue('First');
    await expect(page.getByTestId('saved-views-use-current')).toHaveCount(0);
    // A name of another view is refused, in words.
    await page.getByTestId('saved-views-name').fill('Second');
    await page.getByTestId('saved-views-confirm').click();
    await expect(page.getByTestId('saved-views-dialog').getByRole('alert')).toHaveText('You already have a view with this name.');
    await page.getByTestId('saved-views-name').fill('Renamed');
    await page.getByTestId('saved-views-confirm').click();
    await expect(chip('Renamed')).toHaveAttribute('aria-pressed', 'true');
    expect((await prisma.savedView.findUniqueOrThrow({ where: { id: one.id } })).filters).toMatchObject({ search: 'aaa' });

    // Another view's filters, handed to this one.
    await chip('Second').click();
    await expect(chip('Renamed')).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId(`saved-view-edit-${one.id}`).click();
    await page.getByTestId('saved-views-use-current').check();
    await page.getByTestId('saved-views-confirm').click();
    await expect(chip('Renamed')).toHaveAttribute('aria-pressed', 'true');
    expect((await prisma.savedView.findUniqueOrThrow({ where: { id: one.id } })).filters).toMatchObject({ search: 'bbb' });
    await prisma.savedView.deleteMany({ where: { createdById: me.id, surface: 'mentors' } });
  });

  test('roles, offers and placements keep their filters as views too', async ({ page }) => {
    await signInAndSettle(page, adminA, PW, '/admin');
    for (const [path, wanted] of [
      ['/admin/requisitions', 'status=OPEN'],
      ['/admin/offers', 'status=SENT'],
      ['/admin/placements', 'invoiceState=INVOICEABLE'],
    ]) {
      await page.goto(`${path}?${wanted}`);
      await page.getByTestId('saved-views-save').click();
      await page.getByTestId('saved-views-name').fill('My round');
      await page.getByTestId('saved-views-confirm').click();
      await expect(page.getByTestId('saved-views-dialog')).toHaveCount(0);
      await page.goto(path);
      await page.getByRole('button', { name: 'My round', exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${path}\\?${wanted}$`));
    }
  });

  test('a list starts with the view chosen for it, unless its address asks for something else', async ({ page }) => {
    await signInAndSettle(page, adminA, PW, '/admin');
    for (const [surface, box] of [['users', 'users-search'], ['companies', 'companies-search'], ['mentors', 'mentors-search'], ['mentorship', 'mentorship-search'], ['board', 'board-search']] as const) {
      const start = page.getByRole('button', { name: 'Open this list with “My start” every time' });
      await page.goto(`/admin/${surface}?search=morning`);
      await page.getByTestId('saved-views-save').click();
      await page.getByTestId('saved-views-name').fill('My start');
      await page.getByTestId('saved-views-confirm').click();
      await start.click();
      await expect(start).toHaveAttribute('aria-pressed', 'true');

      await page.goto(`/admin/${surface}`);
      await expect(page.getByTestId(box)).toHaveValue('morning');
      // Cleared stays cleared, and a link's own filter wins.
      await page.getByTestId(box).fill('');
      await expect(page).not.toHaveURL(/search=/);
      await page.waitForTimeout(600);
      await expect(page.getByTestId(box)).toHaveValue('');
      await page.goto(`/admin/${surface}?search=other`);
      await expect(start).toBeVisible();
      await expect(page.getByTestId(box)).toHaveValue('other');
    }
    await prisma.savedView.deleteMany({ where: { orgId, name: 'My start' } });
  });

  test('a preset the server did not take stays in the browser and moves the next time', async ({ page }) => {
    await signInAndSettle(page, adminB, PW, '/admin');
    await page.evaluate(() => localStorage.setItem('users-views', JSON.stringify([{ name: 'Kept one', filters: { search: 'kept' } }])));
    let refused = 0;
    await page.route('**/api/admin/saved-views', (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      refused += 1;
      return route.fulfill({ status: 503, json: {} });
    });
    await page.goto('/admin/users');
    await expect.poll(() => refused).toBeGreaterThan(0);
    expect(await page.evaluate(() => localStorage.getItem('users-views'))).toContain('Kept one');
    await page.unroute('**/api/admin/saved-views');
    await page.reload();
    await expect(page.getByRole('button', { name: 'Kept one', exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('users-views'))).toBeNull();
  });

  test('old localStorage presets move to the server once, and the key is cleared', async ({ page }) => {
    await signInAndSettle(page, adminB, PW, '/admin');
    await page.evaluate(() => localStorage.setItem('mentors-views', JSON.stringify([{ name: 'Archived ones', filters: { search: '', statusView: 'ARCHIVED' } }])));
    await page.goto('/admin/mentors');
    await expect(page.getByRole('button', { name: 'Archived ones', exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('mentors-views'))).toBeNull();
    const views = (await (await page.request.get('/api/admin/saved-views?surface=mentors')).json()).views;
    expect(views).toMatchObject([{ name: 'Archived ones', visibility: 'PRIVATE', mine: true, filters: { statusView: 'ARCHIVED' } }]);
    // A reload does not post it again.
    await page.reload();
    await expect(page.getByRole('button', { name: 'Archived ones', exact: true })).toBeVisible();
    expect(await prisma.savedView.count({ where: { orgId, surface: 'mentors' } })).toBe(1);
  });

  test('the admin surfaces are ADMIN only, and only known ones exist', async ({ page }) => {
    await signInAndSettle(page, adminA, PW, '/admin');
    expect((await page.request.get('/api/admin/saved-views?surface=nope')).status()).toBe(400);
    await page.context().clearCookies();
    await signInAndSettle(page, mentor, PW, '/mentor');
    expect((await page.request.get('/api/admin/saved-views?surface=users')).status()).toBe(403);
    expect((await page.request.post('/api/admin/saved-views', { data: { surface: 'users', name: 'x', filters: {} } })).status()).toBe(403);
  });

  test('an observer and a programme admin keep views of their own, and share none', async ({ browser }) => {
    const stamp = `${Date.now()}-${Math.round(performance.now())}`;
    const org = await prisma.organization.create({ data: { name: `SV tier ${stamp}`, slug: `sv-tier-${stamp}` } });
    const cohort = await prisma.cohort.create({ data: { name: `SV cohort ${stamp}`, orgId: org.id } });
    const emails = ['sv-full', 'sv-obs', 'sv-prg'].map((n) => uniqueEmail(n));
    const [full, obs, prg] = [
      await seedUser(emails[0], 'SavedViews123', 'ADMIN', 'Views Full', org.id),
      await seedUser(emails[1], 'SavedViews123', 'ADMIN', 'Views Observer', org.id),
      await seedUser(emails[2], 'SavedViews123', 'ADMIN', 'Views Programme', org.id),
    ];
    await prisma.user.update({ where: { id: obs.id }, data: { adminLevel: 'OBSERVER' } });
    await prisma.user.update({ where: { id: prg.id }, data: { adminLevel: 'PROGRAM_ADMIN' } });
    await prisma.adminScopeGrant.create({ data: { userId: prg.id, orgId: org.id, cohortId: cohort.id, createdById: full.id } });
    const shared = await prisma.savedView.create({ data: { orgId: org.id, surface: 'mentorship', name: 'Team view', filters: { status: 'ACTIVE' }, visibility: 'ORG', createdById: full.id } });
    try {
      for (const [email, seesShared] of [[emails[1], true], [emails[2], false]] as const) {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        await signInAndSettle(page, email, 'SavedViews123', '/admin');
        await page.goto('/admin/mentorship');
        await page.getByTestId('saved-views-save').click();
        await page.getByTestId('saved-views-name').fill('Just mine');
        await expect(page.getByTestId('saved-views-share')).toHaveCount(0);
        await page.getByTestId('saved-views-confirm').click();
        await expect(page.getByRole('button', { name: 'Just mine', exact: true })).toBeVisible();
        await expect(page.getByTestId(`saved-view-chip-${shared.id}`)).toHaveCount(seesShared ? 1 : 0);
        const own = await prisma.savedView.findFirstOrThrow({ where: { orgId: org.id, name: 'Just mine', visibility: 'PRIVATE' } });
        // The refusals are the server's, not the missing checkbox.
        expect((await page.request.post('/api/admin/saved-views', { data: { surface: 'mentorship', name: 'Pushed', filters: {}, visibility: 'ORG' } })).status()).toBe(403);
        expect((await page.request.patch(`/api/admin/saved-views/${own.id}`, { data: { visibility: 'ORG' } })).status()).toBe(403);
        expect((await page.request.delete(`/api/admin/saved-views/${shared.id}`)).status()).toBe(403);
        expect((await page.request.delete(`/api/admin/saved-views/${own.id}`)).status()).toBe(200);
        await ctx.close();
      }
    } finally {
      await prisma.savedView.deleteMany({ where: { orgId: org.id } });
      await prisma.adminScopeGrant.deleteMany({ where: { orgId: org.id } });
      for (const e of emails) await cleanupByEmail(e);
      await prisma.cohort.deleteMany({ where: { orgId: org.id } });
      await prisma.organization.delete({ where: { id: org.id } }).catch(() => undefined);
    }
  });

  test('a mentor keeps private views on their own list, and reaches nothing else', async ({ page, browser }) => {
    const mentee = uniqueEmail('sv2-mentee');
    const [me, theirs] = await Promise.all([prisma.user.findFirst({ where: { email: mentor } }), seedUser(mentee, PW, 'MENTEE', `SV2 Mentee ${stamp}`, orgId)]);
    await prisma.mentorshipRelation.create({ data: { orgId, mentorId: me!.id, menteeId: theirs.id } });
    const adminView = await prisma.savedView.create({ data: { orgId, surface: 'users', name: 'Admin only', filters: {}, visibility: 'ORG', createdById: (await prisma.user.findFirst({ where: { email: adminA } }))!.id } });
    try {
      await signInAndSettle(page, mentor, PW, '/mentor');
      // A preset from before moves up once.
      await page.evaluate(() => localStorage.setItem('mentor-mentees-views', JSON.stringify([{ name: 'By name', filters: { sort: 'name' } }])));
      await page.goto('/mentor/mentees');
      await page.getByRole('button', { name: 'By name', exact: true }).click();
      await expect(page.getByTestId('mentee-sort')).toHaveValue('name');
      expect(await page.evaluate(() => localStorage.getItem('mentor-mentees-views'))).toBeNull();
      // No sharing offered, and none through the API.
      await page.getByTestId('saved-views-save').click();
      await expect(page.getByTestId('saved-views-name')).toBeVisible();
      await expect(page.getByTestId('saved-views-share')).toHaveCount(0);
      expect((await page.request.post('/api/admin/saved-views', { data: { surface: 'mentees', name: 'x', filters: {}, visibility: 'ORG' } })).status()).toBe(400);
      const id = (await (await page.request.get('/api/admin/saved-views?surface=mentees')).json()).views[0].id;
      expect((await page.request.patch(`/api/admin/saved-views/${id}`, { data: { visibility: 'ORG' } })).status()).toBe(400);
      // An admin's shared view does not exist for a mentor.
      expect((await page.request.patch(`/api/admin/saved-views/${adminView.id}`, { data: { name: 'x' } })).status()).toBe(404);
      expect((await page.request.delete(`/api/admin/saved-views/${adminView.id}`)).status()).toBe(404);

      // An admin sees only their own on that list.
      const a = await (await browser.newContext()).newPage();
      await signInAndSettle(a, adminA, PW, '/admin');
      expect((await (await a.request.get('/api/admin/saved-views?surface=mentees')).json()).views).toEqual([]);
      expect((await page.request.delete(`/api/admin/saved-views/${id}`)).status()).toBe(200);
    } finally {
      await prisma.mentorshipRelation.deleteMany({ where: { menteeId: theirs.id } });
      await cleanupByEmail(mentee);
    }
  });
});
