import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInViaApi, signInAndSettle, gotoSettled, MARKETING_HOST, asHost } from './helpers/auth';

/**
 * The monthly invoice CSV (#3846, src/lib/affiliateInvoiceImport.ts): the admin
 * picks the columns, previews (nothing written), imports; each paid invoice is a
 * payment through the one writer (source INVOICE) with its list price beside it;
 * a re-upload adds nothing, a month typed by hand is not counted twice, and the
 * column choice comes back next time. The row rules are pinned by
 * scripts/test/affiliate-invoice-import-rule.test.mjs.
 *
 * SYNTHETIC ONLY: a throwaway MARKETING org, invented headers, invoices and prices.
 */

const PW = 'AffInvoice123!';
const host = asHost(MARKETING_HOST);
const STAMP = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
const PLAN = {
  currency: 'EUR',
  // A first payment up to 30.00 earns 3.00, above it 9.00: the list price (24.40) and
  // the paid amount (119.00) of the imported invoice fall in different bands.
  tiers: [{ upToMinor: 3_000, commissionMinor: 300 }],
  topCommissionMinor: 900,
  percentBps: 1_000,
  switchAtCustomer: 3,
  boundaryCustomer: 'PERCENT',
  windowMonths: 24,
  payoutDays: 7,
  afterNotice: 'RUN_OUT',
  monthAligned: true,
  timeZone: 'Europe/Berlin',
};
// 5 free, 5.00 base for the first 6, then 0.10; no VAT.
const PRICE_LIST = { freeUpTo: 5, baseCovers: 6, baseFeeMilli: 500_000, steps: [{ upTo: null, unitMilli: 10_000 }], vatBps: 0, reverseChargeAddsVat: true };
const C1 = `C1-${STAMP}`;
const C2 = `C2-${STAMP}`;
const ref = (n: number) => `INV-${n}-${STAMP}`;
// Invented headers: the admin maps them, nothing in the code knows them.
const CSV = [
  'Bill No;Bill Date;Client;Net;Gross;Cur;State;Settled;Tx',
  `${ref(1)};15.10.2026;${C1};38;45,22;EUR;settled;45,22;250`, // C1's October: typed by hand already → skipped
  `${ref(2)};16.10.2026;${C2};100;119,00;EUR;settled;119,00;200`, // new: paid 119.00, list 24.40
  `${ref(3)};17.10.2026;${C2};10;11,90;EUR;open;0;20`, // not paid
  `${ref(4)};18.10.2026;UNKNOWN-${STAMP};10;11,90;EUR;settled;11,90;20`, // no partner brought it
].join('\n');
const COLUMNS = { invoiceRef: 'Bill No', date: 'Bill Date', customerRef: 'Client', paidAmount: 'Settled', currency: 'Cur', status: 'State', paidValue: 'settled', transactions: 'Tx' };

let orgId = '';
let partnerId = '';
let email = '';
let api: APIRequestContext;

const upload = (data: Record<string, unknown>) => api.post('/api/admin/affiliate/invoices/import', { headers: host, data });

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ playwright, baseURL }) => {
  orgId = (await prisma.organization.create({ data: { name: `Acme Sales Invoices ${STAMP}`, slug: `aff-inv-${STAMP}`, vertical: 'MARKETING' } })).id;
  await prisma.affiliateProgramSettings.create({ data: { orgId, plan: PLAN, planVersion: 1, planEffectiveAt: new Date('2026-01-01T00:00:00Z'), priceList: PRICE_LIST } });
  partnerId = (await prisma.affiliatePartner.create({ data: { orgId, code: `inv-${STAMP}`, displayName: 'Invoice Partner' } })).id;
  email = uniqueEmail('aff-inv-admin');
  await seedUser(email, PW, 'ADMIN', 'Invoice Admin', { orgId });
  api = await playwright.request.newContext({ baseURL });
  expect((await signInViaApi(api, email, PW, { host: MARKETING_HOST })).ok).toBe(true);
  // C1's first month was typed by transaction count; C2 is known but has paid nothing yet.
  const typed = await api.post('/api/admin/affiliate/payments', {
    headers: host,
    data: { partnerId, customerExternalRef: C1, transactionCount: 20, receivedOn: '2026-10-01', externalPaymentRef: '' },
  });
  expect(typed.status()).toBe(201);
  await prisma.affiliateCustomer.create({ data: { orgId, partnerId, externalRef: C2 } });
});

test.afterAll(async () => {
  await api?.dispose();
  if (orgId) {
    const where = { orgId };
    await prisma.affiliateClawbackSettlement.deleteMany({ where }).catch(() => {});
    await prisma.affiliateClawback.deleteMany({ where }).catch(() => {});
    await prisma.affiliateRefund.deleteMany({ where }).catch(() => {});
    await prisma.affiliateCommission.deleteMany({ where }).catch(() => {});
    await prisma.affiliatePayment.deleteMany({ where }).catch(() => {});
    await prisma.affiliateCustomer.deleteMany({ where }).catch(() => {});
    await prisma.affiliatePartner.deleteMany({ where }).catch(() => {});
    await prisma.affiliateProgramSettings.deleteMany({ where }).catch(() => {});
    await prisma.auditLog.deleteMany({ where }).catch(() => {});
  }
  if (email) await cleanupByEmail(email);
  if (orgId) await prisma.organization.deleteMany({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

test('without a column choice the server answers with the header; a preview writes nothing', async () => {
  const first = await upload({ csv: CSV, dryRun: true });
  expect(first.status()).toBe(400);
  const body = await first.json();
  expect(body.code).toBe('columns');
  expect(body.header).toEqual(['Bill No', 'Bill Date', 'Client', 'Net', 'Gross', 'Cur', 'State', 'Settled', 'Tx']);

  const before = await prisma.affiliatePayment.count({ where: { orgId } });
  const preview = await upload({ csv: CSV, columns: COLUMNS, dryRun: true });
  expect(preview.status()).toBe(200);
  const p = await preview.json();
  expect(p.counts).toMatchObject({ CREATE: 1, SKIP: 3, ERROR: 0 });
  const reasons = Object.fromEntries(p.rows.map((r: { key: string; status: string; reason: string | null }) => [r.key, `${r.status}:${r.reason}`]));
  expect(reasons).toEqual({
    [ref(1)]: 'SKIP:month_recorded',
    [ref(2)]: 'CREATE:null',
    [ref(3)]: 'SKIP:not_paid',
    [ref(4)]: 'SKIP:unknown_customer',
  });
  // 200 transactions: 5.00 + 194 × 0.10 = 24.40.
  expect(p.rows.find((r: { key: string }) => r.key === ref(2))).toMatchObject({ paidMinor: 11_900, listAmountMinor: 2_440, transactionCount: 200 });
  expect(await prisma.affiliatePayment.count({ where: { orgId } })).toBe(before);
  expect(await prisma.affiliateProgramSettings.findUniqueOrThrow({ where: { orgId } }).then((s) => s.invoiceColumns)).toBeNull();
});

test('the import writes the paid invoice through the writer; the tier follows the list price', async () => {
  const res = await upload({ csv: CSV, columns: COLUMNS, dryRun: false });
  expect(res.status()).toBe(200);
  expect((await res.json()).counts).toMatchObject({ CREATE: 1, SKIP: 3 });
  const paid = await prisma.affiliatePayment.findFirstOrThrow({
    where: { orgId, externalPaymentRef: ref(2) },
    select: { amountMinor: true, listAmountMinor: true, transactionCount: true, unitPriceMinor: true, source: true, receivedAt: true, commission: { select: { kind: true, amountMinor: true } } },
  });
  expect(paid).toMatchObject({ amountMinor: 11_900, listAmountMinor: 2_440, transactionCount: 200, unitPriceMinor: null, source: 'INVOICE' });
  expect(paid.receivedAt.toISOString()).toBe('2026-10-16T00:00:00.000Z');
  // 2nd customer: the band is picked by the list price 24.40 (→ 3.00), not by the paid 119.00 (→ 9.00).
  expect(paid.commission).toEqual({ kind: 'TIER', amountMinor: 300 });
  expect(await prisma.auditLog.count({ where: { orgId, action: 'affiliate.invoice_import' } })).toBe(1);
  expect((await prisma.affiliateProgramSettings.findUniqueOrThrow({ where: { orgId } })).invoiceColumns).toMatchObject(COLUMNS);
});

test('a re-upload adds nothing, and the saved columns are used when none are sent', async () => {
  const res = await upload({ csv: CSV, dryRun: false });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.columns).toMatchObject(COLUMNS);
  expect(body.counts).toMatchObject({ CREATE: 0, UNCHANGED: 1, SKIP: 3 });
  expect(await prisma.affiliatePayment.count({ where: { orgId, source: 'INVOICE' } })).toBe(1);
});

test('the screen: choose the file, the saved columns come back, preview, then import', async ({ page }) => {
  test.slow();
  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, email, PW, '/admin');
  await gotoSettled(page, '/admin/affiliates/invoices');
  const next = [
    'Bill No;Bill Date;Client;Net;Gross;Cur;State;Settled;Tx',
    `${ref(5)};03.11.2026;${C2};10;12,50;EUR;settled;12,50;`,
  ].join('\n');
  await page.getByTestId('invoice-file').setInputFiles({ name: 'invoices.csv', mimeType: 'text/csv', buffer: Buffer.from(next) });
  await expect(page.getByTestId('invoice-column-invoiceRef')).toHaveValue('Bill No');
  await expect(page.getByTestId('invoice-report-title')).toContainText(/Preview/);
  await expect(page.getByTestId('invoice-count-CREATE')).toHaveText('1 new');
  await expect(page.getByTestId('invoice-row').filter({ hasText: ref(5) })).toHaveAttribute('data-status', 'CREATE');
  expect(await prisma.affiliatePayment.count({ where: { orgId, externalPaymentRef: ref(5) } })).toBe(0);

  // Changing a column invalidates the preview: import is offered only after a fresh one.
  await page.getByTestId('invoice-column-transactions').selectOption('');
  await expect(page.getByTestId('invoice-import')).toBeDisabled();
  await page.getByTestId('invoice-preview').click();
  await expect(page.getByTestId('invoice-import')).toBeEnabled();
  await page.getByTestId('invoice-import').click();
  await expect(page.getByTestId('invoice-report-title')).toContainText('Imported');
  await expect.poll(() => prisma.affiliatePayment.count({ where: { orgId, externalPaymentRef: ref(5), source: 'INVOICE' } })).toBe(1);
});

test('the rest of an invoice paid later is one more payment; a smaller total and a credit note are refunds (#4238, #3475)', async ({ page }) => {
  test.slow();
  // A customer in the percent phase: the third to pay (switchAtCustomer 3).
  const customer = `C3-${STAMP}`;
  const invoice = ref(30);
  await prisma.affiliateCustomer.create({ data: { orgId, partnerId, externalRef: customer } });
  const csv = (paid: string, day = '20.11.2026') => ['Bill No;Bill Date;Client;Net;Gross;Cur;State;Settled;Tx', `${invoice};${day};${customer};50;50,00;EUR;settled;${paid};`].join('\n');
  const run = async (paid: string, dryRun: boolean, day?: string) => (await upload({ csv: csv(paid, day), columns: COLUMNS, dryRun })).json();
  const stored = () =>
    prisma.affiliatePayment.findMany({
      where: { orgId, customer: { externalRef: customer } },
      orderBy: { externalPaymentRef: 'asc' },
      select: { externalPaymentRef: true, invoiceRef: true, amountMinor: true, receivedAt: true, commission: { select: { kind: true, amountMinor: true } } },
    });

  expect((await run('20,00', false)).counts).toMatchObject({ CREATE: 1, UPDATE: 0 });
  const preview = await run('35,00', true, '25.11.2026');
  expect(preview.counts).toMatchObject({ CREATE: 0, UPDATE: 1 });
  expect(preview.rows[0]).toMatchObject({ status: 'UPDATE', reason: 'difference', differenceMinor: 1_500, paidMinor: 3_500 });
  expect(await stored()).toHaveLength(1);

  // The rest comes in two deliveries; the second keeps the old invoice date.
  expect((await run('35,00', false, '25.11.2026')).counts).toMatchObject({ UPDATE: 1 });
  expect((await run('50,00', false)).counts).toMatchObject({ UPDATE: 1 });
  const rows = await stored();
  expect(rows.map((r) => [r.externalPaymentRef, r.invoiceRef, r.amountMinor, r.receivedAt.toISOString().slice(0, 10), r.commission?.kind, r.commission?.amountMinor])).toEqual([
    [invoice, null, 2_000, '2026-11-20', 'PERCENT', 200],
    [`${invoice}#2`, invoice, 1_500, '2026-11-25', 'PERCENT', 150],
    // Never before what is recorded already.
    [`${invoice}#3`, invoice, 1_500, '2026-11-25', 'PERCENT', 150],
  ]);

  // The same delivery again: nothing.
  expect((await run('50,00', false)).counts).toMatchObject({ CREATE: 0, UPDATE: 0, UNCHANGED: 1 });

  // Less than recorded: money went back. Each payment gives back its share, once.
  const refunds = () => prisma.affiliateRefund.findMany({ where: { orgId, payment: { customer: { externalRef: customer } } }, orderBy: [{ createdAt: 'asc' }, { amountMinor: 'desc' }], select: { amountMinor: true, commissionMinor: true, source: true } });
  expect((await run('30,00', true)).rows[0]).toMatchObject({ status: 'UPDATE', reason: 'refund', refundMinor: 2_000 });
  expect(await refunds()).toEqual([]);
  expect((await run('30,00', false)).counts).toMatchObject({ UPDATE: 1, ERROR: 0 });
  expect((await run('30,00', false)).counts).toMatchObject({ UPDATE: 0, UNCHANGED: 1 });
  expect((await refunds()).map((x) => [x.amountMinor, x.commissionMinor, x.source])).toEqual([
    [800, 80, 'INVOICE'],
    [600, 60, 'INVOICE'],
    [600, 60, 'INVOICE'],
  ]);
  expect((await stored()).map((x) => x.commission?.amountMinor)).toEqual([120, 90, 90]);

  // A credit note names the invoice with a negative amount: 5,00 of the 30,00 left.
  expect((await run('-5,00', true, '27.11.2026')).rows[0]).toMatchObject({ status: 'UPDATE', reason: 'refund', refundMinor: 500 });
  expect((await run('-5,00', false, '27.11.2026')).counts).toMatchObject({ UPDATE: 1, ERROR: 0 });
  expect((await run('-5,00', false, '27.11.2026')).counts).toMatchObject({ UPDATE: 0, UNCHANGED: 1 });
  expect((await run('-90,00', false, '28.11.2026')).rows[0]).toMatchObject({ status: 'SKIP', reason: 'refund_exceeds_payment' });
  const unknown = ['Bill No;Bill Date;Client;Net;Gross;Cur;State;Settled;Tx', `${ref(31)};27.11.2026;${customer};5;5,00;EUR;settled;-5,00;`].join('\n');
  expect((await (await upload({ csv: unknown, columns: COLUMNS, dryRun: false })).json()).rows[0]).toMatchObject({ status: 'SKIP', reason: 'refund_without_invoice' });
  expect((await refunds()).reduce((sum, x) => sum + x.amountMinor, 0)).toBe(2_500);
  expect(await stored()).toHaveLength(3);

  // The payments and commissions screens name the invoice on a later payment.
  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, email, PW, '/admin');
  await gotoSettled(page, `/admin/affiliates/payments?q=${encodeURIComponent(invoice)}`);
  await expect(page.getByTestId('affiliate-payment-of-invoice')).toHaveCount(2);
  await expect(page.getByTestId('affiliate-payment-of-invoice').first()).toContainText(invoice);
  await gotoSettled(page, '/admin/affiliates/commissions');
  await expect(page.getByTestId('affiliate-commission-of-invoice')).toHaveCount(2);

  // The import screen offers a file that only brings the rest of an invoice.
  await gotoSettled(page, '/admin/affiliates/invoices');
  await page.locator('input[type="file"]').setInputFiles({ name: 'rest.csv', mimeType: 'text/csv', buffer: Buffer.from(csv('62,50', '26.11.2026')) });
  await expect(page.getByTestId('invoice-row-difference')).toContainText('12.50');
  await expect(page.locator('[data-testid="invoice-row"][data-status="UPDATE"]')).toHaveCount(1);
  // And one that only gives money back.
  await page.locator('input[type="file"]').setInputFiles({ name: 'credit.csv', mimeType: 'text/csv', buffer: Buffer.from(csv('-2,50', '29.11.2026')) });
  await expect(page.getByTestId('invoice-row-refund')).toContainText('2.50');
});

test('the form explains itself: the paid value is picked from the file, an amount as Transactions warns, a closed Import says why (#4014)', async ({ page }) => {
  test.slow();
  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, email, PW, '/admin');
  await gotoSettled(page, '/admin/affiliates/invoices');
  const file = [
    'Bill No;Bill Date;Client;Net;Gross;Cur;State;Settled;Tx',
    `${ref(6)};04.11.2026;${C2};10;12,50;EUR;settled;12,50;`,
    `${ref(7)};05.11.2026;${C2};10;12,50;EUR;open;0;`,
  ].join('\n');
  await page.getByTestId('invoice-file').setInputFiles({ name: 'invoices.csv', mimeType: 'text/csv', buffer: Buffer.from(file) });
  await expect(page.getByTestId('invoice-count-CREATE')).toHaveText('1 new');
  // The preview that ran on choosing the file is enough: Import is open at once.
  await expect(page.getByTestId('invoice-import')).toBeEnabled();

  // The status column's own values are offered; the saved one is selected.
  const paid = page.getByTestId('invoice-column-paidValue');
  await expect(paid).toHaveValue('settled');
  await expect(paid.locator('option[value="open"]')).toHaveCount(1);
  await expect(page.getByTestId('invoice-import-blocked')).toHaveCount(0);

  // An amount column as Transactions is flagged at once, before any preview.
  await expect(page.getByTestId('invoice-transactions-warning')).toHaveCount(0);
  await page.getByTestId('invoice-column-transactions').selectOption('Gross');
  await expect(page.getByTestId('invoice-transactions-warning')).toContainText('"Gross"');
  // …and Import says why it is closed: the columns changed since the preview.
  await expect(page.getByTestId('invoice-import')).toBeDisabled();
  await expect(page.getByTestId('invoice-import-blocked')).toHaveAttribute('data-reason', 'changed');
  await page.getByTestId('invoice-column-transactions').selectOption('');
  await expect(page.getByTestId('invoice-transactions-warning')).toHaveCount(0);

  // Leaving the paid value empty is a marked field, with the reason under Import.
  await paid.selectOption('');
  await page.getByTestId('invoice-preview').click();
  await expect(page.getByTestId('invoice-import-blocked')).toHaveAttribute('data-reason', 'fix_columns');

  // A file whose invoices are all recorded already: nothing new, and it says so.
  await paid.selectOption('settled');
  await page.getByTestId('invoice-preview').click();
  await expect(page.getByTestId('invoice-import')).toBeEnabled();
  await page.getByTestId('invoice-import').click();
  await expect(page.getByTestId('invoice-report-title')).toContainText('Imported');
  await expect(page.getByTestId('invoice-import-blocked')).toHaveCount(0);
  await page.getByTestId('invoice-preview').click();
  await expect(page.getByTestId('invoice-import-blocked')).toHaveAttribute('data-reason', 'nothing_new');
});

// #4583: the same list as a workbook. Dates and amounts are real cells there, and a
// computed 12.505 shown as 12.51 is imported as what the person sees.
test('an Excel file is read like the CSV; an amount counts as Excel shows it', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, email, PW, '/admin');
  await gotoSettled(page, '/admin/affiliates/invoices');
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Bill No', 'Bill Date', 'Client', 'Net', 'Gross', 'Cur', 'State', 'Settled', 'Tx'],
    [ref(8), new Date(Date.UTC(2026, 10, 6)), C2, 10, 12.505, 'EUR', 'settled', 12.505, null],
  ]);
  sheet.H2.z = '#,##0.00';
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Bills');
  const buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  await page.getByTestId('invoice-file').setInputFiles({ name: 'invoices.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
  const row = page.getByTestId('invoice-row').filter({ hasText: ref(8) });
  await expect(row).toHaveAttribute('data-status', 'CREATE');
  await expect(row).toContainText('12.51');
});
