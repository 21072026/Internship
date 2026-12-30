import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInViaApi, signInAndSettle, gotoSettled, MARKETING_HOST, asHost } from './helpers/auth';

/**
 * The unified affiliate data import (#4080): one workbook → a check → the real
 * run. History up to the cut-off day is stored as it was (IMPORT payments, the
 * commissions as recorded, their payouts); later invoices go through the payment
 * writer and the plan decides. A repeat delivery writes nothing new; a later one
 * adds only what is new; one bad row blocks the whole file.
 *
 * SYNTHETIC ONLY: a throwaway MARKETING org, invented codes and amounts.
 */

const PW = 'AffData123!';
const host = asHost(MARKETING_HOST);
const S = `${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
const PLAN = {
  currency: 'EUR',
  tiers: [{ upToMinor: 10_000, commissionMinor: 300 }],
  topCommissionMinor: 900,
  percentBps: 1_000,
  switchAtCustomer: 3,
  boundaryCustomer: 'PERCENT',
  windowMonths: 24,
  payoutDays: 7,
  afterNotice: 'RUN_OUT',
  monthAligned: false,
  timeZone: 'Europe/Berlin',
};
const A = `acme-${S}`;
const B = `beta-${S}`;

let orgId = '';
let email = '';
let api: APIRequestContext;

type Sheets = Record<string, (string | number)[][]>;
function workbook(sheets: Sheets): Buffer {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
const FIRST: Sheets = {
  '1 Partner': [
    ['partner_code', 'name', 'email', 'status', 'special_from', 'special_percent', 'special_switch_at_customer', 'special_window_months', 'special_until', 'after_counter'],
    [A, 'Acme Partner', `acme-${S}@partner.example`, 'ACTIVE', '', '', '', '', '', ''],
    [B, 'Beta Partner', '', 'ACTIVE', '2025-01-01', '25', '1', '60', '2026-05-31', 'RESTART'],
  ],
  '2 Kunden': [
    ['customer_no', 'customer_name', 'partner_code', 'registered_on', 'status'],
    [`K-A-${S}`, 'Shop A GmbH', A, '2026-02-20', 'ACTIVE'],
    [`K-B-${S}`, 'Shop B UG', B, '2026-04-01', 'ACTIVE'],
    [`K-C-${S}`, 'Shop C', A, '2026-06-20', 'ACTIVE'],
  ],
  '3 Rechnungen': [
    ['invoice_no', 'customer_no', 'invoice_date', 'paid_amount', 'paid_on', 'payment_status', 'transaction_count'],
    [`RE-A1-${S}`, `K-A-${S}`, '2026-03-01', '50,00', '2026-03-02', 'PAID', ''],
    [`RE-A2-${S}`, `K-A-${S}`, '2026-04-01', '50,00', '2026-04-02', 'PAID', ''],
    [`RE-B1-${S}`, `K-B-${S}`, '2026-04-10', '40,00', '10.04.2026', 'PAID', ''],
    [`RE-A3-${S}`, `K-A-${S}`, '2026-07-01', '50,00', '2026-07-02', 'PAID', ''],
    [`RE-C1-${S}`, `K-C-${S}`, '2026-07-05', '80,00', '2026-07-06', 'PAID', ''],
    [`RE-B2-${S}`, `K-B-${S}`, '2026-08-01', '40,00', '2026-08-02', 'PAID', ''],
    [`RE-X-${S}`, `K-C-${S}`, '2026-09-01', '0', '', 'OPEN', ''],
  ],
  '4 Provisionen': [
    ['partner_code', 'customer_no', 'invoice_no', 'commission_amount', 'status', 'payout_ref'],
    [A, `K-A-${S}`, `RE-A1-${S}`, '3,00', 'PAID', `PO-1-${S}`],
    [B, `K-B-${S}`, `RE-B1-${S}`, '10,00', 'APPROVED', ''],
  ],
  '5 Auszahlungen': [
    ['payout_ref', 'partner_code', 'amount', 'paid_on', 'bank_reference'],
    [`PO-1-${S}`, A, '3,00', '2026-05-20', 'TRX 1'],
  ],
  Anleitung: [['sheet', 'column', 'EN'], ['partners', 'partner_code', 'the code']],
};

const upload = (file: Buffer, dryRun: boolean, cutoff = '2026-05-31') =>
  api.post('/api/admin/affiliate/data-import', {
    headers: host,
    multipart: { file: { name: 'data.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: file }, cutoff, dryRun: String(dryRun) },
  });
const commissionOf = async (ref: string) => {
  const p = await prisma.affiliatePayment.findFirstOrThrow({ where: { orgId, externalPaymentRef: ref }, select: { source: true, commission: { select: { kind: true, amountMinor: true, status: true, payoutId: true } } } });
  return p.commission ? `${p.source}:${p.commission.kind}:${p.commission.amountMinor}:${p.commission.status}${p.commission.payoutId ? ':payout' : ''}` : `${p.source}:none`;
};

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ playwright, baseURL }) => {
  orgId = (await prisma.organization.create({ data: { name: `Acme Sales Data ${S}`, slug: `aff-data-${S}`, vertical: 'MARKETING' } })).id;
  email = uniqueEmail('aff-data-admin');
  await seedUser(email, PW, 'ADMIN', 'Data Admin', { orgId });
  api = await playwright.request.newContext({ baseURL });
  expect((await signInViaApi(api, email, PW, { host: MARKETING_HOST })).ok).toBe(true);
  expect((await api.put('/api/admin/affiliate/settings/plan', { headers: host, data: PLAN })).status()).toBe(200);
});

test.afterAll(async () => {
  await api?.dispose();
  if (orgId) {
    const where = { orgId };
    await prisma.job.deleteMany({ where }).catch(() => {});
    await prisma.affiliateClawbackSettlement.deleteMany({ where }).catch(() => {});
    await prisma.affiliateClawback.deleteMany({ where }).catch(() => {});
    await prisma.affiliateRefund.deleteMany({ where }).catch(() => {});
    await prisma.affiliateCommission.deleteMany({ where }).catch(() => {});
    await prisma.affiliatePayout.deleteMany({ where }).catch(() => {});
    await prisma.affiliatePayment.deleteMany({ where }).catch(() => {});
    await prisma.affiliateCustomer.deleteMany({ where }).catch(() => {});
    await prisma.affiliatePartnerTerms.deleteMany({ where }).catch(() => {});
    await prisma.affiliatePartner.deleteMany({ where }).catch(() => {});
    await prisma.affiliateProgramSettings.deleteMany({ where }).catch(() => {});
    await prisma.auditLog.deleteMany({ where }).catch(() => {});
  }
  if (email) await cleanupByEmail(email);
  if (orgId) await prisma.organization.deleteMany({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

test('the empty template carries every table and the column guide', async () => {
  const res = await api.get('/api/admin/affiliate/data-import/template', { headers: host });
  expect(res.status()).toBe(200);
  const wb = XLSX.read(await res.body(), { type: 'buffer' });
  expect(wb.SheetNames).toEqual(['partners', 'customers', 'invoices', 'commissions', 'payouts', 'columns']);
  expect(XLSX.utils.sheet_to_json<string[]>(wb.Sheets.invoices, { header: 1 })[0]).toContain('paid_amount');
});

test('check, then import: history as recorded, later invoices by the rules', async () => {
  const file = workbook(FIRST);
  const dry = await (await upload(file, true)).json();
  expect(dry.blocked).toBe(false);
  expect(dry.written).toBe(false);
  expect(dry.found).toMatchObject({ partners: '1 Partner', invoices: '3 Rechnungen' });
  expect(dry.sheets.partners.counts).toMatchObject({ CREATE: 2 });
  expect(dry.sheets.customers.counts).toMatchObject({ CREATE: 3 });
  expect(dry.sheets.invoices.counts).toMatchObject({ CREATE: 6, SKIP: 1, ERROR: 0 });
  expect(dry.sheets.commissions.counts).toMatchObject({ CREATE: 2 });
  expect(dry.sheets.payouts.counts).toMatchObject({ CREATE: 1 });
  expect(await prisma.affiliatePartner.count({ where: { orgId } })).toBe(0);
  // What the file adds up to per partner, to compare with the source.
  expect(dry.partnerTotals).toEqual([
    { code: A, name: 'Acme Partner', paidMinor: 300, openMinor: 0 },
    { code: B, name: 'Beta Partner', paidMinor: 0, openMinor: 1000 },
  ]);

  const real = await (await upload(file, false)).json();
  expect(real.written).toBe(true);
  expect(real.sheets.invoices.counts.ERROR).toBe(0);
  // History: stored as it was.
  expect(await commissionOf(`RE-A1-${S}`)).toBe('IMPORT:IMPORTED:300:PAID:payout');
  expect(await commissionOf(`RE-A2-${S}`)).toBe('IMPORT:none');
  expect(await commissionOf(`RE-B1-${S}`)).toBe('IMPORT:IMPORTED:1000:APPROVED');
  // After the cut-off: the plan decides. K-A's later payment: Acme has not switched (2 customers < 3).
  expect(await commissionOf(`RE-A3-${S}`)).toBe('INVOICE:none');
  // K-C is Acme's 2nd customer: the one-off commission.
  expect(await commissionOf(`RE-C1-${S}`)).toBe('INVOICE:TIER:300:PENDING');
  // K-B first paid under Beta's special terms (25 % from customer 1): it keeps them.
  expect(await commissionOf(`RE-B2-${S}`)).toBe('INVOICE:PERCENT:1000:PENDING');
  expect(await prisma.affiliatePayment.count({ where: { orgId, externalPaymentRef: `RE-X-${S}` } })).toBe(0);
  expect(await prisma.affiliatePartnerTerms.count({ where: { orgId } })).toBe(2);
  expect((await prisma.affiliateCustomer.findFirstOrThrow({ where: { orgId, externalRef: `K-B-${S}` } })).sourceName).toBe('Shop B UG');
  const payout = await prisma.affiliatePayout.findFirstOrThrow({ where: { orgId } });
  expect(payout).toMatchObject({ amountMinor: 300, reference: 'TRX 1' });
  expect(await prisma.auditLog.count({ where: { orgId, action: 'affiliate.data_import.run' } })).toBe(1);
});

test('a plan change leaves the imported commissions as recorded', async () => {
  const change = async (percentBps: number) =>
    expect((await api.put('/api/admin/affiliate/settings/plan', { headers: host, data: { ...PLAN, percentBps } })).status()).toBe(200);
  await change(2_000);
  expect(await commissionOf(`RE-A1-${S}`)).toBe('IMPORT:IMPORTED:300:PAID:payout');
  expect(await commissionOf(`RE-B1-${S}`)).toBe('IMPORT:IMPORTED:1000:APPROVED');
  const drift = await (await api.get('/api/admin/affiliate/commissions/drift', { headers: host })).json();
  expect(drift.drift).toEqual([]);
  await change(PLAN.percentBps);
});

test('the removed three-file screen opens the workbook import, and its API is gone', async () => {
  const old = await api.get('/admin/affiliates/migration', { headers: host, maxRedirects: 0 });
  expect(old.status()).toBe(307);
  expect(old.headers().location).toContain('/admin/affiliates/import');
  expect((await api.post('/api/admin/affiliate/migration', { headers: host, data: {} })).status()).toBe(404);
});

test('the same file again writes nothing new; a later delivery adds only what is new', async () => {
  const counts = async () => ({
    payments: await prisma.affiliatePayment.count({ where: { orgId } }),
    commissions: await prisma.affiliateCommission.count({ where: { orgId } }),
    payouts: await prisma.affiliatePayout.count({ where: { orgId } }),
    partners: await prisma.affiliatePartner.count({ where: { orgId } }),
    customers: await prisma.affiliateCustomer.count({ where: { orgId } }),
  });
  const before = await counts();
  const again = await (await upload(workbook(FIRST), false)).json();
  expect(again.blocked).toBe(false);
  expect(again.sheets.invoices.counts).toMatchObject({ CREATE: 0, UNCHANGED: 6, SKIP: 1 });
  expect(again.sheets.payouts.counts).toMatchObject({ CREATE: 0, UNCHANGED: 1 });
  expect(await counts()).toEqual(before);

  // Next month: only invoices (and a renamed customer); the open invoice is now paid.
  const later = workbook({
    customers: [['customer_no', 'customer_name', 'partner_code'], [`K-C-${S}`, 'Shop C Renamed', A]],
    invoices: [
      ['invoice_no', 'customer_no', 'invoice_date', 'paid_amount', 'paid_on', 'payment_status'],
      [`RE-C1-${S}`, `K-C-${S}`, '2026-07-05', '80,00', '2026-07-06', 'PAID'],
      [`RE-X-${S}`, `K-C-${S}`, '2026-09-01', '80,00', '2026-09-03', 'PAID'],
    ],
  });
  const next = await (await upload(later, false, '')).json();
  expect(next.written).toBe(true);
  expect(next.sheets.invoices.counts).toMatchObject({ CREATE: 1, UNCHANGED: 1 });
  expect(next.sheets.customers.counts).toMatchObject({ UPDATE: 1 });
  expect(await commissionOf(`RE-X-${S}`)).toBe('INVOICE:none'); // K-C's later payment, Acme not switched
  expect((await prisma.affiliateCustomer.findFirstOrThrow({ where: { orgId, externalRef: `K-C-${S}` } })).sourceName).toBe('Shop C Renamed');
  expect((await counts()).payments).toBe(before.payments + 1);
});

test('a larger total of a recorded invoice adds the difference: by the rules, or as history up to the cut-off (#4238)', async () => {
  const delivery = (rows: string[][]) => workbook({ invoices: [['invoice_no', 'customer_no', 'invoice_date', 'paid_amount', 'paid_on', 'payment_status'], ...rows] });
  // K-B earns 25 %; its RE-B2 was recorded with 40,00. K-A's RE-A2 is history.
  const [b2, a2] = await Promise.all([`RE-B2-${S}`, `RE-A2-${S}`].map((ref) => prisma.affiliatePayment.findFirstOrThrow({ where: { orgId, externalPaymentRef: ref } })));
  const euros = (minor: number) => (minor / 100).toFixed(2).replace('.', ',');
  const b2Total = (extra: number) => [`RE-B2-${S}`, `K-B-${S}`, '2026-07-10', euros(b2.amountMinor + extra), '2026-08-20', 'PAID'];
  const count = () => prisma.affiliatePayment.count({ where: { orgId } });
  const before = await count();

  const dry = await (await upload(delivery([b2Total(3_000)]), true, '')).json();
  expect(dry.blocked).toBe(false);
  expect(dry.sheets.invoices.counts).toMatchObject({ CREATE: 0, UPDATE: 1, ERROR: 0 });
  expect(dry.sheets.invoices.rows).toEqual([{ row: 1, key: `RE-B2-${S}`, status: 'UPDATE', reason: 'difference', differenceMinor: 3_000 }].map((r) => expect.objectContaining(r)));
  expect(await count()).toBe(before);

  const real = await (await upload(delivery([b2Total(3_000)]), false, '')).json();
  expect(real.sheets.invoices.counts).toMatchObject({ UPDATE: 1, ERROR: 0 });
  const rest = await prisma.affiliatePayment.findFirstOrThrow({ where: { orgId, invoiceRef: `RE-B2-${S}` }, include: { commission: true } });
  expect(rest).toMatchObject({ externalPaymentRef: `RE-B2-${S}#2`, amountMinor: 3_000, source: 'INVOICE' });
  expect(rest.receivedAt.toISOString().slice(0, 10)).toBe('2026-08-20');
  expect(rest.commission).toMatchObject({ kind: 'PERCENT', amountMinor: 750, status: 'PENDING' });

  // Again: nothing.
  const again = await (await upload(delivery([b2Total(3_000)]), false, '')).json();
  expect(again.sheets.invoices.counts).toMatchObject({ UNCHANGED: 1, UPDATE: 0 });

  // Less: money went back (#3475). It is shown first, recorded once, and takes its share of the commission.
  const refunds = () => prisma.affiliateRefund.aggregate({ where: { orgId, payment: { OR: [{ externalPaymentRef: `RE-B2-${S}` }, { invoiceRef: `RE-B2-${S}` }] } }, _sum: { amountMinor: true } }).then((x) => x._sum.amountMinor ?? 0);
  const lessDry = await (await upload(delivery([b2Total(1_000)]), true, '')).json();
  expect(lessDry.sheets.invoices.rows).toEqual([expect.objectContaining({ status: 'UPDATE', reason: 'refund', refundMinor: 2_000 })]);
  expect(await refunds()).toBe(0);
  for (const counts of [{ UPDATE: 1, UNCHANGED: 0 }, { UPDATE: 0, UNCHANGED: 1 }]) {
    const less = await (await upload(delivery([b2Total(1_000)]), false, '')).json();
    expect(less.blocked).toBe(false);
    expect(less.sheets.invoices.counts).toMatchObject({ ...counts, ERROR: 0 });
    expect(await refunds()).toBe(2_000);
  }
  // REFUNDED: all that is left; its commissions are cancelled.
  const all = b2Total(1_000).with(3, '0').with(5, 'REFUNDED');
  for (const counts of [{ UPDATE: 1, UNCHANGED: 0 }, { UPDATE: 0, UNCHANGED: 1 }]) {
    expect((await (await upload(delivery([all]), false, '')).json()).sheets.invoices.counts).toMatchObject({ ...counts, ERROR: 0 });
    expect(await refunds()).toBe(b2.amountMinor + 3_000);
  }
  expect(await prisma.affiliateCommission.findUniqueOrThrow({ where: { id: rest.commission!.id } })).toMatchObject({ status: 'REJECTED' });
  expect(await count()).toBe(before + 1);

  // Paid further before the cut-off day: history, without a commission.
  const old = delivery([[`RE-A2-${S}`, `K-A-${S}`, a2.receivedAt.toISOString().slice(0, 10), euros(a2.amountMinor + 500), a2.receivedAt.toISOString().slice(0, 10), 'PAID']]);
  const history = await (await upload(old, false, a2.receivedAt.toISOString().slice(0, 10))).json();
  expect(history.sheets.invoices.rows).toEqual([expect.objectContaining({ status: 'UPDATE', reason: 'historic_difference', differenceMinor: 500 })]);
  const oldRest = await prisma.affiliatePayment.findFirstOrThrow({ where: { orgId, invoiceRef: `RE-A2-${S}` }, include: { commission: true } });
  expect(oldRest).toMatchObject({ source: 'IMPORT', amountMinor: 500, commission: null });
});

test('a commission already recorded as approved cannot be "paid" by a second delivery', async () => {
  // Beta's RE-B1 commission is stored APPROVED. A delivery saying it was paid with a
  // new payout would otherwise be skipped as "already there" and paid again later.
  const paidLater = workbook({
    ...FIRST,
    '4 Provisionen': [
      ['partner_code', 'customer_no', 'invoice_no', 'commission_amount', 'status', 'payout_ref'],
      [A, `K-A-${S}`, `RE-A1-${S}`, '3,00', 'PAID', `PO-1-${S}`],
      [B, `K-B-${S}`, `RE-B1-${S}`, '10,00', 'PAID', `PO-2-${S}`],
    ],
    '5 Auszahlungen': [
      ['payout_ref', 'partner_code', 'amount', 'paid_on'],
      [`PO-1-${S}`, A, '3,00', '2026-05-20'],
      [`PO-2-${S}`, B, '10,00', '2026-05-25'],
    ],
  });
  const payouts = await prisma.affiliatePayout.count({ where: { orgId } });
  const res = await (await upload(paidLater, false)).json();
  expect(res.blocked).toBe(true);
  expect(res.issues).toContainEqual({ sheet: 'commissions', row: 2, code: 'commission_differs', subject: `RE-B1-${S}` });
  expect(await prisma.affiliatePayout.count({ where: { orgId } })).toBe(payouts);
});

test('one bad row blocks the whole delivery', async () => {
  const before = await prisma.affiliatePayment.count({ where: { orgId } });
  const bad = workbook({
    partners: [['partner_code', 'name'], [`gamma-${S}`, 'Gamma Partner']],
    customers: [['customer_no', 'partner_code'], [`K-G-${S}`, `gamma-${S}`]],
    invoices: [['invoice_no', 'customer_no', 'invoice_date', 'paid_amount'], [`RE-G1-${S}`, `K-G-${S}`, '2026-03-01', '20,00']],
    commissions: [['partner_code', 'customer_no', 'invoice_no', 'commission_amount', 'status'], [`gamma-${S}`, `K-G-${S}`, `RE-G1-${S}`, '5,00', 'PAID']],
  });
  const res = await (await upload(bad, false)).json();
  expect(res.blocked).toBe(true);
  expect(res.written).toBe(false);
  expect(res.issues).toContainEqual({ sheet: 'commissions', row: 1, code: 'paid_without_payout', subject: 'payout_ref' });
  expect(await prisma.affiliatePartner.count({ where: { orgId, code: `gamma-${S}` } })).toBe(0);
  expect(await prisma.affiliatePayment.count({ where: { orgId } })).toBe(before);
  // Not a workbook at all.
  const junk = await api.post('/api/admin/affiliate/data-import', { headers: host, multipart: { file: { name: 'x.xlsx', mimeType: 'text/plain', buffer: Buffer.from('not a workbook') }, dryRun: 'true' } });
  expect([400, 200]).toContain(junk.status());
});

test('the screen checks first and imports only what it checked', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, email, PW, '/admin');
  await gotoSettled(page, '/admin/affiliates/import');
  const file = workbook({
    partners: [['partner_code', 'name'], [`delta-${S}`, 'Delta Partner']],
    customers: [['customer_no', 'partner_code'], [`K-D-${S}`, `delta-${S}`]],
    invoices: [['invoice_no', 'customer_no', 'invoice_date', 'paid_amount'], [`RE-D1-${S}`, `K-D-${S}`, '2026-03-01', '20,00']],
    commissions: [['partner_code', 'customer_no', 'invoice_no', 'commission_amount', 'status'], [`delta-${S}`, `K-D-${S}`, `RE-D1-${S}`, '5,00', 'APPROVED']],
  });
  await page.getByTestId('data-import-file').setInputFiles({ name: 'delta.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: file });
  await expect(page.getByTestId('data-import-run')).toBeDisabled();
  await page.getByTestId('data-import-check').click();
  await expect(page.getByTestId('data-import-status')).toContainText('No issues');
  await expect(page.getByTestId('data-import-sheet-partners')).toContainText('1');
  await expect(page.getByTestId('data-import-totals').getByRole('row').nth(1)).toContainText(/Delta Partner.*0\.00.*5\.00/);
  expect(await prisma.affiliatePartner.count({ where: { orgId, code: `delta-${S}` } })).toBe(0);
  await page.getByTestId('data-import-run').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Import' }).click();
  await expect(page.getByTestId('data-import-status')).toContainText('Imported');
  expect(await prisma.affiliatePartner.count({ where: { orgId, code: `delta-${S}` } })).toBe(1);
});
