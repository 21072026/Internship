import crypto from 'node:crypto';
import { test, expect } from '@playwright/test';
import { prisma } from './helpers/db';

/**
 * The partner list an upstream source system pulls (#4078):
 * GET /api/integrations/<source>/partners with an `affiliates:read` key.
 * Pinned: the door (no key 401, wrong scope 403, unknown or another org's
 * source 404, a source bound to another key 403), the payload (codes, names,
 * addresses, status, links — never payout details), the keyset walk with
 * `updatedSince`, and that the INTERNSHIP world has no partner list.
 *
 * SYNTHETIC ONLY: throwaway orgs, invented codes and addresses.
 */

const STAMP = `${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
const SLUG = `e2e-feed-${STAMP}`;
const KEY_PREFIX = `e2e-feed-${STAMP}`;
const orgs: Record<'a' | 'b' | 'intern', string> = { a: '', b: '', intern: '' };
const keys: Record<'read' | 'write' | 'other' | 'b' | 'intern', string> = { read: '', write: '', other: '', b: '', intern: '' };

async function key(name: string, orgId: string, scopes: string): Promise<{ raw: string; id: string }> {
  const raw = `icrm_${crypto.randomBytes(24).toString('hex')}`;
  const row = await prisma.apiKey.create({ data: { name: `${KEY_PREFIX}-${name}`, hashedKey: crypto.createHash('sha256').update(raw).digest('hex'), scopes, orgId } });
  return { raw, id: row.id };
}
const auth = (raw: string) => ({ authorization: `Bearer ${raw}` });

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  orgs.a = (await prisma.organization.create({ data: { name: `Acme Sales Feed ${STAMP}`, slug: `feed-a-${STAMP}`, vertical: 'MARKETING' } })).id;
  orgs.b = (await prisma.organization.create({ data: { name: `Beta Sales Feed ${STAMP}`, slug: `feed-b-${STAMP}`, vertical: 'MARKETING' } })).id;
  orgs.intern = (await prisma.organization.create({ data: { name: `Intern Feed ${STAMP}`, slug: `feed-i-${STAMP}`, vertical: 'INTERNSHIP' } })).id;
  await prisma.affiliateProgramSettings.create({ data: { orgId: orgs.a, referralUrl: 'https://shop.example/start' } });
  await prisma.affiliatePartner.create({ data: { orgId: orgs.a, code: `alpha-${STAMP}`, displayName: 'Alpha Partner', contactEmail: `alpha-${STAMP}@partner.example`, payoutDetailsCipher: 'sealed' } });
  await prisma.affiliatePartner.create({ data: { orgId: orgs.a, code: `beta-${STAMP}`, displayName: 'Beta Partner', status: 'TERMINATED', noticeEffectiveAt: new Date('2026-06-30T00:00:00Z') } });
  await prisma.affiliatePartner.create({ data: { orgId: orgs.b, code: `other-${STAMP}`, displayName: 'Other Org Partner' } });
  const read = await key('read', orgs.a, 'affiliates:read');
  keys.read = read.raw;
  keys.write = (await key('write', orgs.a, 'companies:write')).raw;
  keys.other = (await key('other', orgs.a, 'affiliates:read')).raw;
  keys.b = (await key('b', orgs.b, 'affiliates:read')).raw;
  keys.intern = (await key('intern', orgs.intern, 'affiliates:read')).raw;
  await prisma.integrationSource.create({ data: { orgId: orgs.a, slug: SLUG, label: 'Billing Feed', apiKeyId: read.id } });
  await prisma.integrationSource.create({ data: { orgId: orgs.b, slug: `${SLUG}-b`, label: 'Billing Feed B' } });
  await prisma.integrationSource.create({ data: { orgId: orgs.intern, slug: `${SLUG}-i`, label: 'Intern Feed' } });
});

test.afterAll(async () => {
  const where = { orgId: { in: Object.values(orgs).filter(Boolean) } };
  await prisma.affiliatePartner.deleteMany({ where }).catch(() => {});
  await prisma.affiliateProgramSettings.deleteMany({ where }).catch(() => {});
  await prisma.integrationSource.deleteMany({ where }).catch(() => {});
  await prisma.auditLog.deleteMany({ where }).catch(() => {});
  await prisma.apiKey.deleteMany({ where: { name: { startsWith: KEY_PREFIX } } }).catch(() => {});
  for (const id of Object.values(orgs).filter(Boolean)) await prisma.organization.deleteMany({ where: { id } }).catch(() => {});
  await prisma.$disconnect();
});

test('the door: key, scope, source, binding and product', { tag: '@smoke' }, async ({ request }) => {
  const url = `/api/integrations/${SLUG}/partners`;
  expect((await request.get(url)).status()).toBe(401);
  expect((await request.get(url, { headers: auth(keys.write) })).status()).toBe(403);
  // The source is bound to the read key: another read key of the same org is refused.
  const bound = await request.get(url, { headers: auth(keys.other) });
  expect([bound.status(), (await bound.json()).code]).toEqual([403, 'wrong_source_key']);
  // Another org's key never sees this org's source, nor this org's partners through its own.
  expect((await request.get(url, { headers: auth(keys.b) })).status()).toBe(404);
  const own = await (await request.get(`/api/integrations/${SLUG}-b/partners`, { headers: auth(keys.b) })).json();
  expect(own.data.map((p: { code: string }) => p.code)).toEqual([`other-${STAMP}`]);
  // A world without the partner programme has no partner list.
  expect((await request.get(`/api/integrations/${SLUG}-i/partners`, { headers: auth(keys.intern) })).status()).toBe(403);
});

test('the payload and the keyset walk', async ({ request }) => {
  const url = `/api/integrations/${SLUG}/partners`;
  const first = await request.get(`${url}?limit=1`, { headers: auth(keys.read) });
  expect(first.status()).toBe(200);
  const page1 = await first.json();
  expect(page1.data).toHaveLength(1);
  expect(page1.page.hasMore).toBe(true);
  const page2 = await (await request.get(`${url}?limit=1&cursor=${encodeURIComponent(page1.page.nextCursor)}`, { headers: auth(keys.read) })).json();
  const all = [...page1.data, ...page2.data];
  expect(all.map((p: { code: string }) => p.code).sort()).toEqual([`alpha-${STAMP}`, `beta-${STAMP}`]);

  const alpha = all.find((p: { code: string }) => p.code === `alpha-${STAMP}`);
  expect(alpha).toMatchObject({
    display_name: 'Alpha Partner',
    email: `alpha-${STAMP}@partner.example`,
    status: 'ACTIVE',
    ends_at: null,
    ref_link: `https://shop.example/start?ref=alpha-${STAMP}`,
  });
  // Never payout details, never ids of ours.
  expect(Object.keys(alpha).sort()).toEqual(['code', 'created_at', 'display_name', 'email', 'ends_at', 'ref_link', 'status', 'tracked_link', 'updated_at']);
  expect(JSON.stringify(all)).not.toContain('sealed');
  const beta = all.find((p: { code: string }) => p.code === `beta-${STAMP}`);
  expect(beta).toMatchObject({ status: 'TERMINATED', ends_at: '2026-06-30T00:00:00.000Z', email: null });

  // updatedSince: only what changed since.
  const since = new Date(Date.now() + 1_000).toISOString();
  await new Promise((r) => setTimeout(r, 1_500));
  await prisma.affiliatePartner.updateMany({ where: { orgId: orgs.a, code: `beta-${STAMP}` }, data: { displayName: 'Beta Partner Renamed' } });
  const changed = await (await request.get(`${url}?updatedSince=${encodeURIComponent(since)}`, { headers: auth(keys.read) })).json();
  expect(changed.data.map((p: { display_name: string }) => p.display_name)).toEqual(['Beta Partner Renamed']);
  expect((await request.get(`${url}?updatedSince=yesterday`, { headers: auth(keys.read) })).status()).toBe(400);
});
