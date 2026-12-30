import { test, expect, type Page, type Route } from '@playwright/test';
import { signInAndSettle, gotoSettled } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// An editor that reads its fields back after a save must not take a word typed
// in between: the answer used to overwrite it, with "Saved." on the screen
// (#4715). The PUT is held here, so the state "a save is running" is not a race.
test.use({ serviceWorkers: 'block' });

const PASSWORD = 'EditWhileSaving123!';
const stamp = Date.now();
const email = uniqueEmail('edit-saving');
let orgId = '';

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Saving ${stamp}`, slug: `saving-${stamp}`, plan: 'ENTERPRISE' } })).id;
  await prisma.pipelineStage.createMany({
    data: [
      { orgId, key: 'S_ONE', label: 'One', order: 0 },
      { orgId, key: 'S_TWO', label: 'Two', order: 1, isTerminal: true },
    ],
  });
  await seedUser(email, PASSWORD, 'ADMIN', 'Saving Admin', orgId);
});

test.afterAll(async () => {
  await prisma.evaluationTemplate.deleteMany({ where: { orgId } });
  await prisma.pipelineStage.deleteMany({ where: { orgId } });
  await cleanupByEmail(email);
  await prisma.organization.deleteMany({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

/** Let the server store the PUT, and keep its answer back until `release()`. */
async function holdSave(page: Page, url: string) {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  const handler = async (route: Route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
  };
  await page.route(url, handler);
  return release;
}

test('the stage editor takes no typing while a save runs, and keeps what is typed after it', async ({ page }) => {
  await signInAndSettle(page, email, PASSWORD, '/admin');
  await gotoSettled(page, `/admin/organizations/${orgId}/pipeline`);
  const release = await holdSave(page, `**/api/admin/organizations/${orgId}/pipeline-stages`);
  const label = page.getByTestId('stage-label-S_ONE');
  await label.fill('First');
  await page.getByTestId('pipeline-stages-save').click();
  await expect.poll(async () => (await prisma.pipelineStage.findFirst({ where: { orgId, key: 'S_ONE' } }))?.label).toBe('First');
  await expect(label).toBeDisabled();
  await expect(page.getByTestId('stage-add')).toBeDisabled();
  release();
  await label.fill('First again');
  await page.getByTestId('pipeline-stages-save').click();
  await expect.poll(async () => (await prisma.pipelineStage.findFirst({ where: { orgId, key: 'S_ONE' } }))?.label).toBe('First again');
});

test('saving one evaluation list keeps the unsaved edits of the other', async ({ page }) => {
  await signInAndSettle(page, email, PASSWORD, '/admin');
  await gotoSettled(page, '/admin/settings?tab=evaluation');
  await expect(page.getByTestId('framework-save-MENTEE')).toBeEnabled();
  const first = (scope: string) => page.getByTestId(`framework-${scope}`).locator('input[lang="en"]').first();
  await first('MENTOR').fill('Not saved yet');
  await first('MENTEE').fill('Saved now');
  const release = await holdSave(page, '**/api/admin/evaluation-templates');
  await page.getByTestId('framework-save-MENTEE').click();
  await expect(first('MENTEE')).toBeDisabled();
  release();
  await expect(first('MENTEE')).toBeEnabled();
  await expect(first('MENTEE')).toHaveValue('Saved now');
  await expect(first('MENTOR')).toHaveValue('Not saved yet');
});
