import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail, setOrgFeature } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

// Webhook tenant isolation (#2357, epic #2349). A webhook belongs to the tenant
// that created it; one tenant's admin must not see, edit or delete another
// tenant's endpoints, and — the core leak this fixes — one tenant's event must
// never fan out to another's webhook. The dispatch scoping is unit-level (an
// HTTP endpoint is impractical in e2e); this asserts the admin-management
// isolation and that a created webhook is stamped with the creator's org.

test.afterAll(async () => {
  await prisma.$disconnect();
});

async function orgWithAdmin(tag: string) {
  const stamp = `${Date.now()}-${Math.round(performance.now())}-${tag}`;
  const org = await prisma.organization.create({ data: { name: `WH ${tag} ${stamp}`, slug: `wh-${stamp}` } });
  const email = uniqueEmail(`wh-${tag}`);
  const admin = await seedUser(email, 'WhPass123', 'ADMIN', `${tag} Admin`);
  await prisma.user.update({ where: { id: admin.id }, data: { orgId: org.id } });
  // Webhook subscriptions are the INTEGRATIONS_API feature (#1744).
  await setOrgFeature(org.id, 'INTEGRATIONS_API', true);
  return { org, email };
}

test('a tenant admin sees, edits and deletes only its own webhooks', async ({ page }) => {
  const a = await orgWithAdmin('A');
  const b = await orgWithAdmin('B');
  // A webhook in each org, written straight to the DB with its orgId.
  const hookA = await prisma.webhook.create({ data: { url: 'https://a.example/hook', secret: 's', events: ['interaction.logged'], orgId: a.org.id } });
  const hookB = await prisma.webhook.create({ data: { url: 'https://b.example/hook', secret: 's', events: ['interaction.logged'], orgId: b.org.id } });
  try {
    await signInAndSettle(page, a.email, 'WhPass123', '/admin');

    // GET lists only org A's webhook.
    const list = await (await page.request.get('/api/admin/webhooks')).json();
    const ids = (list.webhooks as { id: string }[]).map((w) => w.id);
    expect(ids).toContain(hookA.id);
    expect(ids).not.toContain(hookB.id);

    // DELETE of org B's webhook is a no-op (scoped deleteMany matches nothing).
    const del = await page.request.delete(`/api/admin/webhooks?id=${hookB.id}`);
    // B's webhook still exists.
    expect(await prisma.webhook.findUnique({ where: { id: hookB.id } })).not.toBeNull();

    // PATCH of org B's webhook is refused/no-op too.
    await page.request.patch(`/api/admin/webhooks?id=${hookB.id}`, { data: { active: false } });
    expect((await prisma.webhook.findUnique({ where: { id: hookB.id } }))?.active).toBe(true);

    // rotate-secret and test-ping are refused across tenants too (destructive /
    // external-facing, so scoped explicitly rather than left to the middleware).
    const rot = await page.request.post(`/api/admin/webhooks/rotate-secret?id=${hookB.id}`);
    expect(rot.status()).toBe(404);
    expect((await prisma.webhook.findUnique({ where: { id: hookB.id } }))?.secret).toBe('s');
    const ping = await page.request.post(`/api/admin/webhooks/test?id=${hookB.id}`);
    expect(ping.status()).toBe(404);

    // A's own webhook rotates: the replaced secret is kept for the overlap (#4440).
    const own = await page.request.post(`/api/admin/webhooks/rotate-secret?id=${hookA.id}`);
    expect(own.status()).toBe(200);
    const rotated = await own.json();
    const row = await prisma.webhook.findUnique({ where: { id: hookA.id } });
    expect(row?.secret).toBe(rotated.secret);
    expect(row?.previousSecret).toBe(hookA.secret);
    expect(row?.previousSecretUntil?.toISOString()).toBe(rotated.previousSecretUntil);
    expect(row!.previousSecretUntil!.getTime()).toBeGreaterThan(Date.now() + 23 * 3_600_000);

    // The page says until when the replaced secret still signs.
    await page.goto('/admin/integrations?tab=api');
    await page.getByRole('button', { name: 'Rotate secret' }).click();
    await page.getByTestId('confirm-dialog-confirm').click();
    await expect(page.getByTestId('webhook-old-secret-until')).toContainText('X-Signature-Previous');
    await expect(page.getByTestId('webhook-old-secret-until')).toBeInViewport();

    // A's own webhook CAN be deleted.
    await page.request.delete(`/api/admin/webhooks?id=${hookA.id}`);
    expect(await prisma.webhook.findUnique({ where: { id: hookA.id } })).toBeNull();
  } finally {
    await prisma.webhook.deleteMany({ where: { id: { in: [hookA.id, hookB.id] } } }).catch(() => {});
    for (const x of [a, b]) {
      await cleanupByEmail(x.email);
      await prisma.organization.delete({ where: { id: x.org.id } }).catch(() => {});
    }
  }
});

test('a webhook created through the API is stamped with the creator’s org', async ({ page }) => {
  const a = await orgWithAdmin('C');
  let createdId: string | undefined;
  try {
    await signInAndSettle(page, a.email, 'WhPass123', '/admin');
    const res = await page.request.post('/api/admin/webhooks', {
      data: { url: 'https://example.com/hook', events: ['interaction.logged'] },
    });
    expect(res.status()).toBe(201);
    createdId = (await res.json()).webhook.id;
    const row = await prisma.webhook.findUnique({ where: { id: createdId! } });
    expect(row?.orgId).toBe(a.org.id);
  } finally {
    if (createdId) await prisma.webhook.delete({ where: { id: createdId } }).catch(() => {});
    await cleanupByEmail(a.email);
    await prisma.organization.delete({ where: { id: a.org.id } }).catch(() => {});
  }
});

// #1555 — the integration health board read the Webhook, AuditDrain and SSO
// rows of EVERY tenant: a tenant admin learned how many endpoints another
// tenant had registered, whether its SIEM drain was failing, and when its IdP
// certificate expires. The tenant-owned rows now count the caller's org only.
test('the integration health board counts only the caller’s own tenant', { tag: '@smoke' }, async ({ page }) => {
  const a = await orgWithAdmin('HA');
  const b = await orgWithAdmin('HB');
  await prisma.organization.update({
    where: { id: b.org.id },
    data: { ssoEnabled: true, ssoProvider: 'saml', ssoIssuer: 'https://idp.example/b', ssoEntryPoint: null },
  });
  const hookB = await prisma.webhook.create({ data: { url: 'https://b.example/health', secret: 's', events: ['interaction.logged'], orgId: b.org.id } });
  const drainB = await prisma.auditDrain.create({
    data: { orgId: b.org.id, url: 'https://b.example/drain', secret: 's', active: false, failures: 20, lastError: 'boom' },
  });
  try {
    await signInAndSettle(page, a.email, 'WhPass123', '/admin');
    const res = await page.request.get('/api/admin/integrations/health');
    expect(res.status()).toBe(200);
    const { connectors } = (await res.json()) as { connectors: { connector: string; state: string; detail: Record<string, unknown> }[] };
    const row = (id: string) => connectors.find((c) => c.connector === id)!;

    expect(row('webhooks').detail.total).toBe(0);
    expect(row('webhooks').state).toBe('not_configured');
    expect(row('audit_drain').detail.total).toBe(0);
    expect(row('audit_drain').state).toBe('not_configured');
    // B's half-configured SSO would read "failing" across tenants.
    expect(row('sso').state).toBe('not_configured');
    expect(row('sso').detail.enabledOrgs).toBe(0);

    // The row reads the delivery log (#4316): a switched-off hook is not healthy.
    const hookA = await prisma.webhook.create({
      data: { url: 'https://a.example/health', secret: 's', events: ['interaction.logged'], orgId: a.org.id, consecutiveFailures: 20, disabledAt: new Date(), disabledReason: '20 consecutive failed deliveries' },
    });
    const event = await prisma.domainEvent.create({ data: { orgId: a.org.id, name: 'interaction.logged', version: 1, payload: {} } });
    await prisma.webhookDelivery.create({
      data: { orgId: a.org.id, webhookId: hookA.id, eventId: event.id, eventName: event.name, deliveryId: 'whd_health', attempt: 1, status: 'DEAD', responseCode: 503 },
    });
    const after = (await (await page.request.get('/api/admin/integrations/health')).json()).connectors.find((c: { connector: string }) => c.connector === 'webhooks');
    expect(after).toMatchObject({ state: 'failing', lastError: 'HTTP 503', detail: { total: 1, active: 0, troubled: 1 } });
  } finally {
    await prisma.webhook.deleteMany({ where: { id: hookB.id } }).catch(() => {});
    await prisma.auditDrain.deleteMany({ where: { id: drainB.id } }).catch(() => {});
    for (const x of [a, b]) {
      await cleanupByEmail(x.email);
      await prisma.organization.delete({ where: { id: x.org.id } }).catch(() => {});
    }
  }
});
