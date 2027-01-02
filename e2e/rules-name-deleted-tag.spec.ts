import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';
import { DRY_RUN_WRITER, evaluateNudgeRule, nudgeRuleSelect } from '@/lib/nudges/evaluate';

// A rule names a tag by its id, in JSON (#4842). "Does not have tag X" meant
// everybody once X was deleted; now the rule stops and says so.

test.afterAll(async () => {
  await prisma.$disconnect();
});

const PW = 'AdminPass123!';

test('deleting a tag stops the nudge that leaves its people out, and both rule lists say so', { tag: '@smoke' }, async ({ page }) => {
  const stamp = Date.now();
  const emails = [uniqueEmail('rdt-admin'), uniqueEmail('rdt-mentee')];
  const org = await prisma.organization.create({ data: { name: `RDT ${stamp}`, slug: `rdt-${stamp}` } });
  const orgId = org.id;
  try {
    await seedUser(emails[0], PW, 'ADMIN', 'Rule Admin', orgId);
    const mentee = await seedUser(emails[1], PW, 'MENTEE', 'Left Out', orgId);
    const [keep, gone, merged] = await Promise.all(['keep', 'gone', 'merged'].map((n) => prisma.tag.create({ data: { orgId, name: `${n} ${stamp}` } })));
    await prisma.userTag.create({ data: { userId: mentee.id, tagId: gone.id } });
    const nudge = (name: string, tagId: string) => prisma.nudgeRule.create({
      data: { orgId, name, enabled: true, trigger: { kind: 'scan' }, segment: { conditions: [{ field: 'role', op: 'eq', value: 'MENTEE' }, { field: 'tag', op: 'notHas', value: tagId }] }, channel: 'IN_APP', bodyEn: 'Hi' },
      select: nudgeRuleSelect,
    });
    const leavesOut = await nudge('leaves out', gone.id);
    const follows = await nudge('follows', merged.id);
    const automation = await prisma.automationRule.create({ data: { orgId, name: 'tags on entry', trigger: 'STAGE_ENTRY', stageKey: 'HIRED_660', conditions: [{ field: 'tag', op: 'notHas', value: gone.id }, { field: 'tag', op: 'has', value: merged.id }], actions: [{ type: 'notifyRole', role: 'mentor' }], enabled: true } });
    const view = await prisma.savedView.create({ data: { orgId, surface: 'candidates', name: 'v', filters: { tags: `${merged.id},${keep.id}` }, createdById: (await prisma.user.findFirstOrThrow({ where: { email: emails[0] } })).id } });
    const boardView = await prisma.savedView.create({ data: { orgId, surface: 'board', name: 'b', filters: { tag: merged.id, search: 'x' }, createdById: view.createdById } });
    expect((await evaluateNudgeRule(leavesOut, { writer: DRY_RUN_WRITER })).recipients).toHaveLength(0);

    await signInAsFreshUser(page, emails[0], PW, '/admin');

    // A merge takes the rules and the saved views along.
    expect((await page.request.post(`/api/tags/${merged.id}/merge`, { data: { into: keep.id } })).ok()).toBe(true);
    expect(JSON.stringify((await prisma.nudgeRule.findUniqueOrThrow({ where: { id: follows.id } })).segment)).toContain(keep.id);
    expect((await prisma.automationRule.findUniqueOrThrow({ where: { id: automation.id } })).conditions).toEqual([{ field: 'tag', op: 'notHas', value: gone.id }, { field: 'tag', op: 'has', value: keep.id }]);
    expect((await prisma.savedView.findUniqueOrThrow({ where: { id: view.id } })).filters).toEqual({ tags: keep.id });
    expect((await prisma.savedView.findUniqueOrThrow({ where: { id: boardView.id } })).filters).toEqual({ tag: keep.id, search: 'x' });

    // The dialog counts the rules before the delete.
    await page.goto('/admin/tags');
    await page.getByTestId(`tag-delete-${gone.id}`).click();
    await expect(page.getByTestId('tag-delete-detach')).toContainText('1 nudge rules');
    await expect(page.getByTestId('tag-delete-detach')).toContainText('1 automation rules');
    await page.getByTestId('tag-delete-confirm').click();
    await expect(page.getByTestId(`tag-row-${gone.id}`)).toHaveCount(0);

    // The tagged mentee now "does not have" the tag, and still gets nothing.
    expect(await evaluateNudgeRule(leavesOut, { writer: DRY_RUN_WRITER })).toMatchObject({ matched: 0, recipients: [] });

    await page.goto('/admin/nudges');
    await expect(page.getByTestId(`nudge-missing-${leavesOut.id}`)).toBeVisible();
    await expect(page.getByTestId(`nudge-missing-${follows.id}`)).toHaveCount(0);
    await page.goto(`/admin/nudges/${leavesOut.id}`);
    await expect(page.getByTestId('nudge-missing')).toBeVisible();
    await expect(page.getByTestId('nudge-condition-1').locator('option:checked').last()).toHaveText('Deleted');

    // A broken rule can be switched off, and not on again.
    await page.goto('/admin/automations');
    await expect(page.getByTestId(`automation-missing-${automation.id}`)).toBeVisible();
    for (const url of [`/api/admin/nudges/${leavesOut.id}`, `/api/admin/automations/${automation.id}`]) {
      expect((await page.request.patch(url, { data: { enabled: false } })).status(), url).toBe(200);
      const on = await page.request.patch(url, { data: { enabled: true } });
      expect(on.status(), url).toBe(400);
      expect((await on.json()).code, url).toBe('foreign_reference');
    }
    expect((await prisma.nudgeRule.findUniqueOrThrow({ where: { id: leavesOut.id } })).enabled).toBe(false);
  } finally {
    await prisma.savedView.deleteMany({ where: { orgId } });
    await prisma.nudgeRule.deleteMany({ where: { orgId } });
    await prisma.automationRule.deleteMany({ where: { orgId } });
    for (const e of emails) await cleanupByEmail(e);
    await prisma.tag.deleteMany({ where: { orgId } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
  }
});
