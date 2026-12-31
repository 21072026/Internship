import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, signInAsFreshUser } from './helpers/auth';
import { confirmDialog, acceptConfirmDialog, cancelConfirmDialog } from './helpers/confirm';

// The daily work on the company/account list (#2436, #2437, #2441 — story #2397).
//
// Three things that all failed silently before, i.e. with a plausible-looking
// screen rather than an error:
//   • ordering — there was none, and the one that mattered most ("what has not
//     moved in weeks") has to put the accounts with NO stage movement LAST, not
//     first, which is the opposite of what MySQL does with NULLs by default;
//   • search — it ran in the browser over the rows already fetched, so once the
//     list is paged it would only ever find what was already on screen;
//   • delete — `window.confirm()` repeated the company's name back and said
//     nothing about the records that go with it.

const DAY = 24 * 60 * 60 * 1000;
const ago = (days: number) => new Date(Date.now() - days * DAY);

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('the list is ordered by the server, and accounts that never moved stage come last', async ({
  page,
}) => {
  const adminEmail = uniqueEmail('co-sort-admin');
  const mentorEmail = uniqueEmail('co-sort-mentor');
  const menteeEmails: string[] = [];
  const pw = 'CoSortPass123';
  const tag = `sort${Date.now()}`;

  const admin = await seedUser(adminEmail, pw, 'ADMIN', 'Company Sort Admin');
  const mentor = await seedUser(mentorEmail, pw, 'MENTOR', 'Company Sort Mentor');

  // Deliberately alphabetical in the OPPOSITE direction to both stage orders,
  // so a list that silently fell back to `name: 'asc'` cannot pass.
  const recent = await prisma.company.create({ data: { name: `AA Recent ${tag}` } });
  const stale = await prisma.company.create({ data: { name: `BB Stale ${tag}` } });
  const never = await prisma.company.create({ data: { name: `CC Never ${tag}` } });

  // A MENTEE OF ITS OWN per relation. `status` defaults to ACTIVE, and "one
  // mentee, at most one ACTIVE mentorship" is a hard invariant (#419,
  // docs/one-active-mentor.md), so three relations sharing one mentee would
  // plant exactly the row shape `prisma/check-active-mentor-duplicates.mjs`
  // exists to find — in whatever database the full suite runs against. The ordering keys are `startDate` and `statusChanges`, so
  // who the mentee is makes no difference to what is under test.
  const relationFor = async (companyId: string, startedDaysAgo: number) => {
    const email = uniqueEmail('co-sort-mentee');
    menteeEmails.push(email);
    const mentee = await seedUser(email, pw, 'MENTEE', 'Company Sort Mentee');
    return prisma.mentorshipRelation.create({
      data: { mentorId: mentor.id, menteeId: mentee.id, companyId, startDate: ago(startedDaysAgo) },
    });
  };

  const recentRel = await relationFor(recent.id, 40);
  const staleRel = await relationFor(stale.id, 200);
  // `never` gets a funnel record too — otherwise "no stage movement" would be
  // indistinguishable from "no records at all", and only the easy half of the
  // rule would be under test.
  await relationFor(never.id, 300);

  await prisma.statusChange.create({
    data: {
      relationId: recentRel.id,
      fromStatus: 'APPLICATION_100',
      toStatus: 'APPROVAL_PENDING_220',
      changedById: admin.id,
      createdAt: ago(1),
    },
  });
  await prisma.statusChange.create({
    data: {
      relationId: staleRel.id,
      fromStatus: 'APPLICATION_100',
      toStatus: 'APPROVAL_PENDING_220',
      changedById: admin.id,
      createdAt: ago(120),
    },
  });
  // A NEWER no-op on the stale record (#2264): same stage in and out, today.
  // It is not a move, so it must change nothing below — and it is the negative
  // control for the no-op filter on the route's `MAX(createdAt)` aggregate
  // (#2528): count it, and `stale` would read as moved today, flipping it with
  // `recent` in both derived orders.
  await prisma.statusChange.create({
    data: {
      relationId: staleRel.id,
      fromStatus: 'APPROVAL_PENDING_220',
      toStatus: 'APPROVAL_PENDING_220',
      changedById: admin.id,
      createdAt: ago(0),
    },
  });

  try {
    await signInAndSettle(page, adminEmail, pw, '/admin');

    // Positions of OUR three rows inside whatever else the tenant holds.
    const orderOf = async (sort: string) => {
      const res = await page.request.get(`/api/companies?all=1&sort=${sort}`);
      expect(res.ok()).toBeTruthy();
      const body = await res.json();
      const names: string[] = body.companies.map((c: { name: string }) => c.name);
      return [recent.name, stale.name, never.name].map((n) => names.indexOf(n));
    };

    // Newest stage movement first: recent (1 day) → stale (120 days) → never (none).
    const [recentAt, staleAt, neverAt] = await orderOf('movement');
    expect(recentAt).toBeGreaterThanOrEqual(0);
    expect(recentAt).toBeLessThan(staleAt);
    expect(staleAt).toBeLessThan(neverAt);

    // Longest in stage first — the exact REVERSE for the two that moved, which
    // is what proves each order is really applied rather than one of them
    // falling through to the other. The account that never moved is still last.
    const [recentWait, staleWait, neverWait] = await orderOf('waiting');
    expect(staleWait).toBeLessThan(recentWait);
    expect(recentWait).toBeLessThan(neverWait);

    // Paged, not just `all=1` (#2528): the two derived orders no longer rank
    // the whole scoped set — the accounts that moved are ranked, and the
    // never-moved tail is paged by the database. Walking the pages must give
    // back exactly the full order, including the page that straddles the two
    // runs, and one page past the end must be empty rather than a repeat.
    const pagedOrder = async (sort: string, pageSize: number) => {
      const names: string[] = [];
      for (let p = 1; p <= Math.ceil(3 / pageSize) + 1; p++) {
        const res = await page.request.get(
          `/api/companies?search=${tag}&sort=${sort}&pageSize=${pageSize}&page=${p}`
        );
        expect(res.ok()).toBeTruthy();
        const body = await res.json();
        expect(body.total).toBe(3);
        names.push(...body.companies.map((c: { name: string }) => c.name));
      }
      return names;
    };
    for (const pageSize of [1, 2]) {
      expect(await pagedOrder('movement', pageSize)).toEqual([recent.name, stale.name, never.name]);
      expect(await pagedOrder('waiting', pageSize)).toEqual([stale.name, recent.name, never.name]);
    }

    // An unknown value is not a 500: it falls back to the default (name A–Z).
    const bogus = await page.request.get('/api/companies?all=1&sort=definitely-not-a-sort');
    expect(bogus.status()).toBe(200);
    const bogusNames: string[] = (await bogus.json()).companies.map((c: { name: string }) => c.name);
    const ours = bogusNames.filter((n) => n.endsWith(tag));
    expect(ours).toEqual([recent.name, stale.name, never.name]);

    // The same orders through a MENTOR's scope, whose company filter the
    // derived path nests inside its relation query — a shape the admin's `{}`
    // scope never exercises. All three funnel records are this mentor's own.
    await signInAsFreshUser(page, mentorEmail, pw, '/mentor');
    expect(await pagedOrder('movement', 2)).toEqual([recent.name, stale.name, never.name]);
    expect(await pagedOrder('waiting', 2)).toEqual([stale.name, recent.name, never.name]);
  } finally {
    await prisma.statusChange.deleteMany({ where: { relationId: { in: [recentRel.id, staleRel.id] } } });
    await prisma.mentorshipRelation.deleteMany({
      where: { companyId: { in: [recent.id, stale.id, never.id] } },
    });
    await prisma.company.deleteMany({ where: { id: { in: [recent.id, stale.id, never.id] } } });
    await cleanupByEmail(adminEmail);
    await cleanupByEmail(mentorEmail);
    for (const email of menteeEmails) await cleanupByEmail(email);
  }
});

test('search and paging happen on the server, and an empty result shows the empty state', async ({
  page,
}) => {
  const adminEmail = uniqueEmail('co-page-admin');
  const pw = 'CoPagePass123';
  const tag = `page${Date.now()}`;
  await seedUser(adminEmail, pw, 'ADMIN', 'Company Paging Admin');

  const created = await Promise.all(
    [1, 2, 3].map((n) => prisma.company.create({ data: { name: `Paged ${tag} ${n}` } }))
  );

  try {
    await signInAndSettle(page, adminEmail, pw, '/admin');

    // The API pages: the same query returns `total` for the whole match and only
    // `pageSize` rows per request.
    const first = await page.request.get(`/api/companies?search=${tag}&pageSize=2&page=1`);
    const firstBody = await first.json();
    expect(firstBody.total).toBe(3);
    expect(firstBody.companies).toHaveLength(2);

    const second = await page.request.get(`/api/companies?search=${tag}&pageSize=2&page=2`);
    const secondBody = await second.json();
    expect(secondBody.total).toBe(3);
    expect(secondBody.companies).toHaveLength(1);

    // A hand-typed page number answers, like a hand-typed `sort` does.
    // `parseInt('9'.repeat(20))` is finite and positive but NOT a safe integer,
    // so an unbounded `page` reaches Prisma as a non-integer `skip` and comes
    // back a 500 — the one failure mode this route's sibling parameter has an
    // explicit acceptance criterion against.
    const absurd = await page.request.get(`/api/companies?search=${tag}&page=99999999999999999999`);
    expect(absurd.status()).toBe(200);
    expect((await absurd.json()).total).toBe(3);

    // Every unbounded read this screen makes, in the order it makes them.
    const unbounded: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/companies?') && r.url().includes('all=1')) unbounded.push(r.url());
    });

    await page.goto('/admin/companies');
    await expect(page.getByTestId('companies-search')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('companies-list')).toBeVisible({ timeout: 20_000 });

    // #2437's actual goal, asserted rather than assumed: paging the grid buys
    // nothing if the screen behind it still downloads the whole account book on
    // every visit. The one control that genuinely needs every account is the
    // login picker, and it loads on first use — not on mount.
    expect(unbounded, 'the account book must not be read just to render the page').toEqual([]);
    const pickerLoaded = page.waitForRequest(
      (r) => r.url().includes('/api/companies?') && r.url().includes('all=1'),
      { timeout: 20_000 }
    );
    await page.getByTestId('company-login-open').click();
    await pickerLoaded;
    await expect(page.getByTestId('company-login-picker')).toBeFocused();
    await page.getByTestId('company-login-close').click();
    await expect(page.getByTestId('company-login-picker')).toHaveCount(0);

    // Typing in the box must produce a REQUEST carrying the term — that is what
    // "the client-side filter is gone" means in practice.
    const searched = page.waitForRequest(
      (r) => r.url().includes('/api/companies?') && r.url().includes(`search=${tag}`),
      { timeout: 20_000 }
    );
    await page.getByTestId('companies-search').fill(tag);
    await searched;

    const list = page.getByTestId('companies-list');
    await expect(list.getByText(created[0].name, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('companies-total')).toContainText('3');

    // A term that matches nothing says so (never "no companies yet"), not a blank grid.
    await page.getByTestId('companies-search').fill(`${tag}-no-such-company`);
    await expect(page.getByTestId('empty-no-matches')).toBeVisible({ timeout: 20_000 });
  } finally {
    await prisma.company.deleteMany({ where: { id: { in: created.map((c) => c.id) } } });
    await cleanupByEmail(adminEmail);
  }
});

test('deleting a company asks in the app and names what is lost and what is only unlinked', async ({
  page,
}) => {
  const adminEmail = uniqueEmail('co-del-admin');
  const mentorEmail = uniqueEmail('co-del-mentor');
  const menteeEmail = uniqueEmail('co-del-mentee');
  const pw = 'CoDelPass123';
  const tag = `del${Date.now()}`;

  await seedUser(adminEmail, pw, 'ADMIN', 'Company Delete Admin');
  const mentor = await seedUser(mentorEmail, pw, 'MENTOR', 'Company Delete Mentor');
  const mentee = await seedUser(menteeEmail, pw, 'MENTEE', 'Company Delete Mentee');

  // Cascade side: a requisition goes with the row (open positions are
  // Requisitions since #1875). Requisition.orgId is required, so the company
  // lives in the default org the admin was seeded into.
  const defaultOrg = await prisma.organization.upsert({
    where: { slug: 'default' },
    update: {},
    create: { slug: 'default', name: 'Default Organization' },
    select: { id: true },
  });
  const company = await prisma.company.create({
    data: {
      name: `Doomed ${tag}`,
      orgId: defaultOrg.id,
      requisitions: { create: [{ orgId: defaultOrg.id, title: 'Backend intern', status: 'OPEN', openings: 1, requiredSkills: [] }] },
    },
  });
  // SetNull side: both of these survive the delete with their company link cleared.
  await prisma.mentorshipRelation.create({
    data: { mentorId: mentor.id, menteeId: mentee.id, companyId: company.id },
  });
  const project = await prisma.project.create({
    data: { name: `Doomed project ${tag}`, ownerType: 'COMPANY', ownerCompanyId: company.id },
  });

  try {
    await signInAndSettle(page, adminEmail, pw, '/admin');
    await page.goto('/admin/companies');
    await expect(page.getByTestId('companies-search')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('companies-search').fill(tag);
    await page.getByTestId(`company-actions-${company.id}`).click({ timeout: 20_000 });
    await page.getByTestId(`delete-company-${company.id}`).click();

    // The in-app dialog, not the browser's confirm() — a spec that had to
    // register page.on('dialog') would be waiting for an event that never fires.
    await expect(confirmDialog(page)).toBeVisible({ timeout: 20_000 });
    await expect(confirmDialog(page)).toContainText(company.name);

    // The two consequences are stated SEPARATELY, each with its counts.
    await expect(page.getByTestId('company-delete-cascade')).toContainText('1 requisitions', {
      timeout: 20_000,
    });
    const detach = page.getByTestId('company-delete-detach');
    await expect(detach).toContainText('1 mentorships');
    await expect(detach).toContainText('1 projects');

    // Cancelling deletes nothing.
    await cancelConfirmDialog(page);
    expect(await prisma.company.count({ where: { id: company.id } })).toBe(1);

    await page.getByTestId(`company-actions-${company.id}`).click();
    await page.getByTestId(`delete-company-${company.id}`).click();
    await acceptConfirmDialog(page);
    await expect(page.getByTestId('empty-no-matches')).toBeVisible({ timeout: 20_000 });

    expect(await prisma.company.count({ where: { id: company.id } })).toBe(0);
    // Cascade really cascaded, and the "kept" side really was kept.
    expect(await prisma.requisition.count({ where: { companyId: company.id } })).toBe(0);
    const survivor = await prisma.project.findUnique({ where: { id: project.id } });
    expect(survivor?.ownerCompanyId).toBeNull();
  } finally {
    await prisma.project.deleteMany({ where: { id: project.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { mentorId: mentor.id } });
    await prisma.company.deleteMany({ where: { id: company.id } });
    await cleanupByEmail(adminEmail);
    await cleanupByEmail(mentorEmail);
    await cleanupByEmail(menteeEmail);
  }
});
