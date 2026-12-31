import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

// A document, a survey, a rule, a limit and a setting name a stage by its key
// (#4845). Removing the stage used to stop them all without a word.

test.afterAll(async () => {
  await prisma.$disconnect();
});

const PW = 'AdminPass123!';

test('removing a stage says what still names it, and each of those says the stage is gone', async ({ page }) => {
  test.slow();
  const stamp = Date.now();
  const email = uniqueEmail('srr-admin');
  const org = await prisma.organization.create({ data: { name: `SRR ${stamp}`, slug: `srr-${stamp}`, plan: 'ENTERPRISE' } });
  const orgId = org.id;
  try {
    await seedUser(email, PW, 'ADMIN', 'Stage Admin', orgId);
    await prisma.pipelineStage.createMany({
      data: [
        { orgId, key: 'S_START', label: 'Start', order: 0 },
        { orgId, key: 'S_SPARE', label: 'Spare', order: 1 },
        { orgId, key: 'S_UNUSED', label: 'Unused', order: 2 },
        { orgId, key: 'S_END', label: 'End', order: 3, isTerminal: true },
      ],
    });
    await prisma.documentRequirement.create({ data: { orgId, key: 'cv', labels: { en: 'CV', tr: 'CV', de: 'CV' }, appliesToStage: 'S_SPARE' } });
    const survey = await prisma.survey.create({ data: { orgId, key: 'k', title: { en: 'Pulse' }, audience: 'MENTEE', anonymity: 'IDENTIFIED', status: 'OPEN' } });
    const campaign = await prisma.surveyCampaign.create({ data: { orgId, surveyId: survey.id, name: 'On spare', trigger: 'STAGE_ENTERED', stageKey: 'S_SPARE' } });
    await prisma.automationRule.create({ data: { orgId, name: 'a', trigger: 'STAGE_ENTRY', stageKey: 'S_SPARE', conditions: [], actions: [{ type: 'setStageDeadline', days: 3 }], enabled: true } });
    const nudge = await prisma.nudgeRule.create({
      data: { orgId, name: 'n', enabled: true, trigger: { kind: 'scan' }, segment: { conditions: [{ field: 'stage', op: 'in', value: ['S_SPARE'] }] }, channel: 'IN_APP', bodyEn: 'Hi' },
    });
    await prisma.stageSla.create({ data: { orgId, stageKey: 'S_SPARE', days: 5 } });
    await prisma.setting.create({ data: { orgId, key: 'evaluationFinalStage', value: 'S_SPARE' } });

    await signInAsFreshUser(page, email, PW, '/admin');
    await page.goto(`/admin/organizations/${orgId}/pipeline`);

    // Nothing names this one: saved without a question.
    await page.getByTestId('stage-remove-S_UNUSED').click();
    await page.getByTestId('pipeline-stages-save').click();
    await expect.poll(() => prisma.pipelineStage.count({ where: { orgId } })).toBe(3);
    await expect(page.getByTestId('stage-row-S_SPARE')).toBeVisible();

    await page.getByTestId('stage-remove-S_SPARE').click();
    await page.getByTestId('pipeline-stages-save').click();
    const line = page.getByTestId('stage-orphans-S_SPARE');
    for (const part of ['Spare:', 'required documents (1)', 'surveys (1)', 'automation rules (1)', 'nudge rules (1)', 'waiting limit', 'evaluation reminders']) {
      await expect(line).toContainText(part);
    }
    await expect(page.getByTestId('stage-orphans').locator('li')).toHaveCount(1);
    // Asked, not saved yet.
    expect(await prisma.pipelineStage.count({ where: { orgId } })).toBe(3);
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => prisma.pipelineStage.count({ where: { orgId } })).toBe(2);

    await page.goto('/admin/documents');
    await expect(page.getByTestId('requirement-stage-gone-cv')).toContainText('S_SPARE');
    await page.goto('/admin/surveys');
    await expect(page.getByTestId(`survey-campaign-${campaign.id}`).getByTestId('survey-campaign-stage-gone')).toBeVisible();
    await page.goto('/admin/nudges');
    await expect(page.getByTestId(`nudge-missing-${nudge.id}`)).toBeVisible();
    await page.goto('/admin/settings?tab=evaluation');
    await expect(page.getByTestId('evaluation-final-stage')).toHaveValue('S_SPARE');
    await expect(page.getByTestId('evaluation-stage-gone')).toBeVisible();
  } finally {
    await prisma.surveyCampaign.deleteMany({ where: { orgId } });
    await prisma.survey.deleteMany({ where: { orgId } });
    await prisma.pipelineStage.deleteMany({ where: { orgId } });
    await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: orgId } });
  }
});
