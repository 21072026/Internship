import crypto from 'node:crypto';
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInViaApi, signInAndSettle, gotoSettled, MARKETING_HOST, asHost } from './helpers/auth';

/**
 * Filters and sort of the admin's affiliate lists (#3539, docs/affiliate-module.md
 * "Admin screens"): commissions, customer payments, partner payouts, partners.
 *
 * Filtering and sorting happen on the SERVER (the lists are paged), from an
 * allowlist: an unknown sort, status or day is a 400, never passed to a query.
 * Every query is the session's org: another org's partner id matches nothing.
 * The commission totals per status follow the filters, and the screen keeps its
 * view in the URL.
 *
 * SYNTHETIC ONLY: throwaway MARKETING orgs, example labels, XTS amounts.
 */

const PW = 'AffFilters123!';
const host = asHost(MARKETING_HOST);
const PLAN = {
  currency: 'XTS',
  tiers: [{ upToMinor: 1_000, commissionMinor: 300 }],
  topCommissionMinor: 900,
  percentBps: 1_000,
  switchAtCustomer: 1,
  boundaryCustomer: 'PERCENT',
  windowMonths: 6,
  payoutDays: 7,
  afterNotice: 'RUN_OUT',
};

const orgs = { mine: '', other: '' };
const emails = { admin: '', otherAdmin: '' };
const partners = { alpha: '', beta: '', foreign: '' };
const contexts: APIRequestContext[] = [];
const api: Record<string, APIRequestContext> = {};
let stamp = '';

test.describe.configure({ mode: 'serial' });

/**
 * Opens a header filter menu. The menu closes on ANY scroll (#4031), and a
 * column that sits under the sticky actions column makes Playwright's click
 * scroll the table box — retrying until the target is clear — so the last of
 * those scroll events can land after the click has opened the menu and shut it
 * again ("element was detached from the DOM", red in e2e-full on CI's
 * production build). Scroll the header clear first and let the scroll event
 * fire, then click without any scrolling left to do.
 */
async function openColumnFilter(page: Page, testId: string) {
  const button = page.getByTestId(testId);
  await button.evaluate((el) => el.scrollIntoView({ block: 'nearest', inline: 'center' }));
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
}

const get = async (who: string, path: string) => {
  const res = await api[who].get(path, { headers: host });
  return { status: res.status(), body: res.status() === 200 ? await res.json() : null };
};

test.beforeAll(async ({ playwright, baseURL }) => {
  stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  for (const k of ['mine', 'other'] as const) {
    orgs[k] = (await prisma.organization.create({ data: { name: `Acme Sales ${k} ${stamp}`, slug: `aff-filter-${k}-${stamp}`, vertical: 'MARKETING' } })).id;
    await prisma.affiliateProgramSettings.create({ data: { orgId: orgs[k], plan: PLAN, planVersion: 1, planEffectiveAt: new Date() } });
  }
  emails.admin = uniqueEmail('aff-filter-admin');
  emails.otherAdmin = uniqueEmail('aff-filter-other');
  await seedUser(emails.admin, PW, 'ADMIN', 'Filters Admin', { orgId: orgs.mine });
  await seedUser(emails.otherAdmin, PW, 'ADMIN', 'Other Admin', { orgId: orgs.other });

  partners.alpha = (await prisma.affiliatePartner.create({ data: { orgId: orgs.mine, code: `flt-alpha-${stamp}`, displayName: 'Alpha Partner', contactEmail: 'alpha@partner.example' } })).id;
  partners.beta = (await prisma.affiliatePartner.create({ data: { orgId: orgs.mine, code: `flt-beta-${stamp}`, displayName: 'Beta Partner', status: 'SUSPENDED' } })).id;
  partners.foreign = (await prisma.affiliatePartner.create({ data: { orgId: orgs.other, code: `flt-foreign-${stamp}`, displayName: 'Foreign Partner' } })).id;

  for (const [who, email] of Object.entries(emails)) {
    const ctx = await playwright.request.newContext({ baseURL });
    contexts.push(ctx);
    expect((await signInViaApi(ctx, email, PW, { host: MARKETING_HOST })).ok, who).toBe(true);
    api[who] = ctx;
  }

  // Through the one writer, so the commissions are the engine's. Beta is paid
  // while still active, then suspended (a suspended partner takes no new payment).
  await prisma.affiliatePartner.update({ where: { id: partners.beta }, data: { status: 'ACTIVE' } });
  const pay = async (who: string, partnerId: string, ref: string, amountMinor: number, receivedOn: string, n: number) => {
    const res = await api[who].post('/api/admin/affiliate/payments', {
      headers: host,
      data: { partnerId, customerExternalRef: ref, amountMinor, receivedOn, externalPaymentRef: `${ref}-P${n}-${stamp}` },
    });
    expect(res.status(), await res.text()).toBe(201);
  };
  await pay('admin', partners.alpha, 'CUST-A1', 4_000, '2026-03-02', 1);
  await pay('admin', partners.alpha, 'CUST-A1', 9_000, '2026-04-15', 2);
  await pay('admin', partners.alpha, 'CUST-A2', 6_000, '2026-05-20', 1);
  await pay('admin', partners.beta, 'CUST-B1', 7_000, '2026-04-01', 1);
  await pay('otherAdmin', partners.foreign, 'CUST-F1', 5_000, '2026-04-01', 1);
  await prisma.affiliatePartner.update({ where: { id: partners.beta }, data: { status: 'SUSPENDED' } });
  await prisma.affiliateCustomer.updateMany({ where: { orgId: orgs.mine, externalRef: 'CUST-A2' }, data: { partnerLabel: 'Acme Synthetic GmbH' } });

  // One payout for alpha: approve its oldest commission and pay it.
  const oldest = await prisma.affiliateCommission.findFirstOrThrow({ where: { orgId: orgs.mine, partnerId: partners.alpha }, orderBy: { dueAt: 'asc' } });
  const approve = await api.admin.post('/api/admin/affiliate/commissions/transition', { headers: host, data: { ids: [oldest.id], transition: 'APPROVE' } });
  expect(approve.status(), await approve.text()).toBe(200);
  const payout = await api.admin.post('/api/admin/affiliate/payouts', { headers: host, data: { partnerId: partners.alpha, commissionIds: [oldest.id], paidOn: '2026-04-20', reference: `BANK-${stamp}` } });
  expect(payout.status(), await payout.text()).toBe(201);
});

test.afterAll(async () => {
  for (const ctx of contexts) await ctx.dispose();
  for (const orgId of Object.values(orgs).filter(Boolean)) {
    await prisma.affiliateCommission.deleteMany({ where: { orgId } }).catch(() => {});
    await prisma.affiliatePayout.deleteMany({ where: { orgId } }).catch(() => {});
    await prisma.affiliatePayment.deleteMany({ where: { orgId } }).catch(() => {});
    await prisma.affiliateCustomer.deleteMany({ where: { orgId } }).catch(() => {});
    await prisma.affiliatePartner.deleteMany({ where: { orgId } }).catch(() => {});
    await prisma.affiliateProgramSettings.deleteMany({ where: { orgId } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { orgId } }).catch(() => {});
  }
  for (const e of Object.values(emails)) if (e) await cleanupByEmail(e);
  for (const orgId of Object.values(orgs).filter(Boolean)) await prisma.organization.deleteMany({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

test('commissions: partner filter, sort by amount, totals follow the filter; refused values are a 400', { tag: '@smoke' }, async () => {
  const all = await get('admin', '/api/admin/affiliate/commissions');
  expect(all.status).toBe(200);
  expect(all.body.total).toBe(4);

  const alpha = await get('admin', `/api/admin/affiliate/commissions?partnerId=${partners.alpha}&sort=amount&dir=desc`);
  expect(alpha.body.total).toBe(3);
  const amounts = alpha.body.rows.map((r: { amountMinor: number }) => r.amountMinor);
  expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
  expect(new Set(alpha.body.rows.map((r: { partner: { id: string } }) => r.partner.id))).toEqual(new Set([partners.alpha]));
  // The totals per status are those of the filtered list, not the programme's.
  const counted = Object.values(alpha.body.totals as Record<string, { count: number }>).reduce((n, t) => n + t.count, 0);
  expect(counted).toBe(3);
  expect(alpha.body.totals.PAID.count).toBe(1);

  const paid = await get('admin', `/api/admin/affiliate/commissions?partnerId=${partners.alpha}&status=PAID`);
  expect(paid.body.total).toBe(1);

  // Another org's partner: an empty list, never its rows.
  const foreign = await get('admin', `/api/admin/affiliate/commissions?partnerId=${partners.foreign}`);
  expect(foreign.status).toBe(200);
  expect(foreign.body.total).toBe(0);

  for (const bad of ['sort=createdAt', 'sort=__proto__', 'dir=sideways', 'status=OPEN', 'kind=BONUS', 'from=2026-02-31', 'from=2026-05-02&to=2026-05-01']) {
    expect((await get('admin', `/api/admin/affiliate/commissions?${bad}`)).status, bad).toBe(400);
  }
});

test('payments and payouts: search, received / paid days, sort; another org sees only its own', { tag: '@smoke' }, async () => {
  const byRef = await get('admin', '/api/admin/affiliate/payments?q=CUST-A1');
  expect(byRef.body.rows.map((r: { customerRef: string }) => r.customerRef)).toEqual(['CUST-A1', 'CUST-A1']);
  const byLabel = await get('admin', '/api/admin/affiliate/payments?q=Synthetic');
  expect(byLabel.body.rows.map((r: { customerRef: string }) => r.customerRef)).toEqual(['CUST-A2']);

  // Both ends inclusive: 1 April to 15 April holds two payments.
  const april = await get('admin', '/api/admin/affiliate/payments?from=2026-04-01&to=2026-04-15&sort=amount&dir=asc');
  expect(april.body.rows.map((r: { amountMinor: number }) => r.amountMinor)).toEqual([7_000, 9_000]);
  expect((await get('admin', '/api/admin/affiliate/payments?sort=receivedAt')).status).toBe(400);
  expect((await get('admin', `/api/admin/affiliate/payments?q=${'x'.repeat(101)}`)).status).toBe(400);
  expect((await get('otherAdmin', '/api/admin/affiliate/payments?q=CUST')).body.rows.map((r: { customerRef: string }) => r.customerRef)).toEqual(['CUST-F1']);

  const payouts = await get('admin', `/api/admin/affiliate/payouts?q=BANK-${stamp}&from=2026-04-20&to=2026-04-20`);
  expect(payouts.body.total).toBe(1);
  expect((await get('admin', '/api/admin/affiliate/payouts?from=2026-04-21')).body.total).toBe(0);
  expect((await get('admin', `/api/admin/affiliate/payouts?partnerId=${partners.beta}`)).body.total).toBe(0);
});

test('partners: status and search filters, sort by open commission', async () => {
  const suspended = await get('admin', '/api/admin/affiliate/partners?status=SUSPENDED');
  expect(suspended.body.partners.map((p: { id: string }) => p.id)).toEqual([partners.beta]);
  const byEmail = await get('admin', '/api/admin/affiliate/partners?q=alpha%40partner');
  expect(byEmail.body.partners.map((p: { id: string }) => p.id)).toEqual([partners.alpha]);
  const open = await get('admin', '/api/admin/affiliate/partners?sort=open&dir=desc');
  const sums = open.body.partners.map((p: { totals: { PENDING: number; APPROVED: number } }) => p.totals.PENDING + p.totals.APPROVED);
  expect(sums).toEqual([...sums].sort((a, b) => b - a));
  expect((await get('admin', '/api/admin/affiliate/partners?sort=iban')).status).toBe(400);
});

test('the commission screen keeps its filters in the URL; a changed filter clears the selection', async ({ page }) => {
  test.slow();
  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, emails.admin, PW, '/admin');
  await gotoSettled(page, '/admin/affiliates/commissions');

  const rows = page.getByTestId('affiliate-commission-row');
  await expect(rows).toHaveCount(3); // pending: alpha's two not yet paid + beta's
  await page.getByTestId('affiliate-commission-table').locator('thead input[type="checkbox"]').check();
  await expect(page.getByTestId('affiliate-commission-APPROVE')).toBeEnabled();

  await page.getByTestId('affiliate-filter-partner').selectOption(partners.alpha);
  await expect(page).toHaveURL(new RegExp(`partnerId=${partners.alpha}`));
  await expect(rows).toHaveCount(2);
  // The bulk action has nothing selected after the list changed.
  await expect(page.getByTestId('affiliate-commission-APPROVE')).toBeDisabled();

  await page.getByTestId('affiliate-commissions-PAID').click();
  await expect(page).toHaveURL(/status=PAID/);
  await expect(rows).toHaveCount(1);

  await page.getByTestId('affiliate-sort-amount').click();
  await expect(page).toHaveURL(/sort=amount/);
  await expect(page.getByTestId('affiliate-sort-amount').locator('xpath=..')).toHaveAttribute('aria-sort', 'descending');

  // A link opens the same view.
  await gotoSettled(page, page.url());
  await expect(page.getByTestId('affiliate-filter-partner')).toHaveValue(partners.alpha);
  await expect(rows).toHaveCount(1);

  await page.getByTestId('affiliate-filter-clear').click();
  await expect(page).not.toHaveURL(/partnerId=/);
  await expect(rows).toHaveCount(3);
});

test('the partners page is a table: sort and filter from the headers, actions at the row end (#4020)', async ({ page }) => {
  test.slow();
  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, emails.admin, PW, '/admin');
  await gotoSettled(page, '/admin/affiliates/partners');
  const table = page.getByTestId('affiliate-partner-list');
  const alpha = page.getByTestId(`affiliate-partner-flt-alpha-${stamp}`);
  const beta = page.getByTestId(`affiliate-partner-flt-beta-${stamp}`);
  await expect(alpha).toBeVisible();
  await expect(beta).toBeVisible();
  // Another org's partner is never here.
  await expect(page.getByTestId(`affiliate-partner-flt-foreign-${stamp}`)).toHaveCount(0);

  // Sort by paid, highest first: alpha has the one payout.
  await page.getByTestId('affiliate-sort-paid').click();
  await expect(page).toHaveURL(/sort=paid/);
  await expect(table.locator('tbody tr').first()).toHaveAttribute('data-testid', `affiliate-partner-flt-alpha-${stamp}`);
  await expect(page.getByTestId('affiliate-sort-paid').locator('xpath=..')).toHaveAttribute('aria-sort', 'descending');

  // Status filter from its header.
  await openColumnFilter(page, 'affiliate-col-filter-status');
  await page.getByTestId('affiliate-col-filter-status-SUSPENDED').click();
  await expect(page).toHaveURL(/status=SUSPENDED/);
  await expect(beta).toBeVisible();
  await expect(alpha).toHaveCount(0);
  await expect(page.getByTestId('affiliate-col-filter-status')).toHaveAttribute('data-active', 'true');
  await openColumnFilter(page, 'affiliate-col-filter-status');
  await page.getByTestId('affiliate-col-filter-status-all').click();
  await expect(page).not.toHaveURL(/status=/);
  await expect(beta).toBeVisible();
  // The list has settled (alpha is back) before the next header menu opens: a
  // re-render underneath an open menu closes it.
  await expect(alpha).toBeVisible();

  // Payout account "given": nobody here gave one → the no-match row, in the table.
  await openColumnFilter(page, 'affiliate-col-filter-payout');
  await page.getByTestId('affiliate-col-filter-payout-set').click();
  await expect(page).toHaveURL(/payout=set/);
  await expect(page.getByTestId('affiliate-partners-no-match')).toBeVisible();
  // A link opens the same view.
  await gotoSettled(page, page.url());
  await expect(page.getByTestId('affiliate-partners-no-match')).toBeVisible();
  await openColumnFilter(page, 'affiliate-col-filter-payout');
  await page.getByTestId('affiliate-col-filter-payout-all').click();
  await expect(page).not.toHaveURL(/payout=/);
  await expect(alpha).toBeVisible();

  // Account "not invited": both (no account, no open invitation).
  await openColumnFilter(page, 'affiliate-col-filter-account');
  await page.getByTestId('affiliate-col-filter-account-none').click();
  await expect(page).toHaveURL(/account=none/);
  await expect(alpha).toBeVisible();
  await expect(beta).toBeVisible();
  await openColumnFilter(page, 'affiliate-col-filter-account');
  await page.getByTestId('affiliate-col-filter-account-linked').click();
  await expect(page.getByTestId('affiliate-partners-no-match')).toBeVisible();
  await page.getByTestId('affiliate-filter-clear').click();
  await expect(alpha).toBeVisible();

  // Row actions: the invite is a visible button; the rest behind "…".
  await expect(alpha.getByTestId(`affiliate-invite-flt-alpha-${stamp}`)).toBeVisible();
  await alpha.getByTestId(`affiliate-row-menu-flt-alpha-${stamp}`).click();
  // The menu lives in <body>, above every row (#4031): its items are visible and
  // nothing covers them (a trial click fails on an obscured target).
  await expect(page.getByTestId(`affiliate-row-menu-flt-alpha-${stamp}-suspend`)).toBeVisible();
  await page.getByTestId(`affiliate-row-menu-flt-alpha-${stamp}-suspend`).click({ trial: true });
  await page.getByTestId(`affiliate-row-menu-flt-alpha-${stamp}-terminate`).click();
  const dialog = page.getByTestId('confirm-dialog');
  await expect(dialog).toContainText('Terminate Alpha Partner');
  await expect(page.getByTestId('confirm-dialog-confirm')).toBeDisabled(); // no date yet
  await page.getByTestId('confirm-dialog-cancel').click();
  await expect(dialog).toHaveCount(0);
  expect((await prisma.affiliatePartner.findUniqueOrThrow({ where: { id: partners.alpha } })).status).toBe('ACTIVE');

  // The suspended partner offers "Reactivate" in its menu.
  await beta.getByTestId(`affiliate-row-menu-flt-beta-${stamp}`).click();
  await expect(page.getByTestId(`affiliate-row-menu-flt-beta-${stamp}-reactivate`)).toBeVisible();
  await page.getByTestId(`affiliate-row-menu-flt-beta-${stamp}-reactivate`).click({ trial: true });
  // Its last item reaches over the row below (beta is the first row): still on top.
  await page.getByTestId(`affiliate-row-menu-flt-beta-${stamp}-terminate`).click({ trial: true, timeout: 5_000 });
});

test('keyboard focus in the partner table never sits under the pinned actions column (#4356)', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, emails.admin, PW, '/admin');
  await page.setViewportSize({ width: 1000, height: 800 });
  await gotoSettled(page, '/admin/affiliates/partners');
  const table = page.getByTestId('affiliate-partner-list');
  await expect(table).toBeVisible();
  await table.locator('thead button').first().focus();
  const stops = await table.locator('thead button').count();
  for (let i = 0; i < stops; i++) {
    const covered = () =>
      page.evaluate(() => {
        const el = document.activeElement!;
        const box = el.getBoundingClientRect();
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return el.closest('thead') && !(hit && (el.contains(hit) || hit.contains(el))) ? el.outerHTML : null;
      });
    await expect.poll(covered, { message: `header stop ${i + 1}` }).toBeNull();
    await page.keyboard.press('Tab');
  }
});

test('approved commissions are paid out from the list, one partner at a time (#4017)', async ({ page }) => {
  test.slow();
  // Every pending commission approved: two of alpha's, one of beta's.
  const pending = await prisma.affiliateCommission.findMany({ where: { orgId: orgs.mine, status: 'PENDING' }, select: { id: true } });
  const approve = await api.admin.post('/api/admin/affiliate/commissions/transition', { headers: host, data: { ids: pending.map((c) => c.id), transition: 'APPROVE' } });
  expect(approve.status(), await approve.text()).toBe(200);

  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, emails.admin, PW, '/admin');
  await gotoSettled(page, '/admin/affiliates/commissions?status=APPROVED');
  const rows = page.getByTestId('affiliate-commission-row');
  await expect(rows).toHaveCount(3);
  const payBtn = page.getByTestId('affiliate-commission-PAY');
  await expect(payBtn).toBeDisabled();

  // Two partners selected: a payout is per partner, and the screen says so.
  await page.getByTestId('affiliate-commission-table').locator('thead input[type="checkbox"]').check();
  await expect(payBtn).toBeDisabled();
  await expect(page.getByTestId('affiliate-commission-pay-one-partner')).toBeVisible();

  // One partner's: the payout dialog, with no account given a warning.
  await page.getByTestId('affiliate-filter-partner').selectOption(partners.alpha);
  await expect(rows).toHaveCount(2);
  await page.getByTestId('affiliate-commission-table').locator('thead input[type="checkbox"]').check();
  await expect(page.getByTestId('affiliate-commission-pay-one-partner')).toHaveCount(0);
  await payBtn.click();
  await expect(page.getByTestId('confirm-dialog')).toContainText('Pay out to Alpha Partner');
  await expect(page.getByTestId('affiliate-pay-summary')).toContainText('2 approved commission(s)');
  await expect(page.getByTestId('affiliate-pay-no-details')).toBeVisible();
  await expect(page.getByTestId('confirm-dialog-confirm')).toHaveText('Record payout');
  // Cancel pays nothing.
  await page.getByTestId('confirm-dialog-cancel').click();
  expect(await prisma.affiliateCommission.count({ where: { orgId: orgs.mine, partnerId: partners.alpha, status: 'APPROVED' } })).toBe(2);

  await payBtn.click();
  await page.getByTestId('affiliate-pay-date').fill('2026-06-01');
  await page.getByTestId('affiliate-pay-reference').fill(`BANK-LIST-${stamp}`);
  await page.getByTestId('confirm-dialog-confirm').click();
  await expect(rows).toHaveCount(0);
  await expect.poll(() => prisma.affiliateCommission.count({ where: { orgId: orgs.mine, partnerId: partners.alpha, status: 'APPROVED' } })).toBe(0);
  const payout = await prisma.affiliatePayout.findFirstOrThrow({ where: { orgId: orgs.mine, reference: `BANK-LIST-${stamp}` } });
  expect(payout.partnerId).toBe(partners.alpha);
  expect(await prisma.affiliateCommission.count({ where: { payoutId: payout.id } })).toBe(2);
  // Beta's approved commission is untouched.
  expect(await prisma.affiliateCommission.count({ where: { orgId: orgs.mine, partnerId: partners.beta, status: 'APPROVED' } })).toBe(1);
});
