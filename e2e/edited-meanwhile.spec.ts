import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';
import { acceptConfirmDialog, cancelConfirmDialog, confirmDialog } from './helpers/confirm';

// #4914: an editor that stores a whole document at once threw away what a second
// administrator had saved since it was opened. Now it asks first.
test('saving over a colleague is a choice, in every editor that stores a whole document', async ({ page }) => {
  test.slow();
  const stamp = Date.now();
  const email = uniqueEmail('edited-meanwhile');
  const org = await prisma.organization.create({ data: { name: `Edited ${stamp}`, slug: `edited-${stamp}`, plan: 'ENTERPRISE' } });
  const orgId = org.id;
  const stage = (key: string, label: string, order: number, isTerminal = false) => ({ orgId, key, label, order, isTerminal });
  const labels = async () => (await prisma.pipelineStage.findMany({ where: { orgId }, orderBy: { order: 'asc' } })).map((s) => s.label);
  try {
    await seedUser(email, 'AdminPass123!', 'ADMIN', 'Edited Admin', orgId);
    await prisma.pipelineStage.createMany({ data: [stage('S_START', 'Start', 0), stage('S_END', 'End', 1, true)] });
    await signInAsFreshUser(page, email, 'AdminPass123!', '/admin');

    await page.goto(`/admin/organizations/${orgId}/pipeline`);
    const start = page.getByTestId('stage-label-S_START');
    await expect(start).toHaveValue('Start');
    await start.fill('Beginning');
    // A colleague adds a stage in another browser.
    await prisma.pipelineStage.create({ data: stage('S_THEIRS', 'Theirs', 2) });

    await page.getByTestId('pipeline-stages-save').click();
    await expect(confirmDialog(page)).toContainText('Somebody else saved this in the meantime.');
    await cancelConfirmDialog(page);
    expect(await labels()).toEqual(['Start', 'End', 'Theirs']);
    await expect(start).toHaveValue('Beginning'); // the typed text is still there

    await page.getByTestId('pipeline-stages-save').click();
    await acceptConfirmDialog(page);
    await expect.poll(labels).toEqual(['Beginning', 'End']);

    // Up to date again: no question.
    await expect(start).toBeEnabled();
    await start.fill('First');
    await page.getByTestId('pipeline-stages-save').click();
    await expect.poll(labels).toEqual(['First', 'End']);
    await expect(confirmDialog(page)).toHaveCount(0);

    // The other editors follow the same contract: the GET's `base` holds until somebody saves.
    const api = page.request;
    const form = await api.post('/api/admin/forms', { data: { key: 'meanwhile', audience: 'MENTEE', surface: 'PROFILE', fields: [] } });
    expect(form.ok(), await form.text()).toBe(true);
    const formUrl = `/api/admin/forms/${(await form.json()).form.id}`;
    const event = 'security.recoveryCodeUsed';
    const editors: { url: string; base: () => Promise<string>; body: (n: number) => object }[] = [
      {
        url: formUrl,
        base: async () => (await (await api.get(formUrl)).json()).base,
        body: (n) => ({ fields: [{ key: `field_${n}`, type: 'TEXT', labels: { en: `Field ${n}` }, required: false, matchable: false }] }),
      },
      {
        url: '/api/admin/evaluation-templates',
        base: async () => (await (await api.get('/api/admin/evaluation-templates')).json()).scopes.MENTEE.base,
        body: (n) => ({ scope: 'MENTEE', criteria: [{ key: `c${n}`, labels: { en: `Criterion ${n}` }, order: 0 }] }),
      },
      {
        url: '/api/admin/offer-templates',
        base: async () => (await (await api.get('/api/admin/offer-templates')).json()).templates.find((x: { locale: string }) => x.locale === 'en').base,
        body: (n) => ({ locale: 'en', bodyMarkdown: `Letter ${n}` }),
      },
      {
        url: '/api/admin/notification-templates',
        base: async () => {
          const { groups } = await (await api.get('/api/admin/notification-templates')).json();
          return groups.flatMap((g: { events: { key: string }[] }) => g.events).find((e: { key: string }) => e.key === event).locales.en.base;
        },
        body: (n) => ({ eventKey: event, locale: 'en', subject: `Subject ${n}`, body: `<p>Body ${n}</p>` }),
      },
    ];
    for (const { url, base, body } of editors) {
      await test.step(url, async () => {
        const opened = await base();
        expect(opened).toBeTruthy();
        const first = await api.put(url, { data: { ...body(1), base: opened } });
        expect(first.ok(), await first.text()).toBe(true);
        const second = await api.put(url, { data: { ...body(2), base: opened } });
        expect(second.status()).toBe(409);
        expect((await second.json()).code).toBe('edited_meanwhile');
        expect((await api.put(url, { data: { ...body(2), base: await base() } })).ok()).toBe(true);
        // Without `base` nothing is compared: "replace their version", and an API caller.
        expect((await api.put(url, { data: body(3) })).ok()).toBe(true);
      });
    }
  } finally {
    await prisma.notificationTemplate.deleteMany({ where: { orgId } });
    await prisma.offerTemplate.deleteMany({ where: { orgId } });
    await prisma.evaluationTemplate.deleteMany({ where: { orgId } });
    await prisma.formDefinition.deleteMany({ where: { orgId } });
    await cleanupByEmail(email);
    await prisma.pipelineStage.deleteMany({ where: { orgId } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
  }
});
