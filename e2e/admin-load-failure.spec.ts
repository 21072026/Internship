import { test, expect, type Page } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { clickAtRest } from './helpers/clickAtRest';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

const PASSWORD = 'AdminLoadFail123!';

// #4493: when a read fails, an admin list says so and offers a retry. It used to
// read "no records", which sends an admin looking for data that is still there.
const LISTS: { url: string; api: string }[] = [
  { url: '/admin/activity', api: '/api/admin/activity' },
  { url: '/admin/agenda-templates', api: '/api/admin/agenda-templates' },
  { url: '/admin/attributes', api: '/api/admin/attributes' },
  { url: '/admin/automations', api: '/api/admin/automations' },
  { url: '/admin/availability', api: '/api/users' },
  { url: '/admin/board', api: '/api/mentorship' },
  { url: '/admin/cohorts', api: '/api/cohorts' },
  { url: '/admin/companies', api: '/api/companies' },
  { url: '/admin/company-inquiries', api: '/api/admin/company-inquiries' },
  { url: '/admin/forms', api: '/api/admin/forms' },
  { url: '/admin/invitations', api: '/api/admin/invitations' },
  { url: '/admin/matching/rounds', api: '/api/admin/match-rounds' },
  { url: '/admin/mentors', api: '/api/users' },
  { url: '/admin/mentorship', api: '/api/mentorship' },
  { url: '/admin/notification-templates', api: '/api/admin/notification-templates' },
  { url: '/admin/nudges', api: '/api/admin/nudges' },
  { url: '/admin/organizations', api: '/api/admin/organizations' },
  { url: '/admin/roster-feeds', api: '/api/admin/roster-feeds' },
  { url: '/admin/skills', api: '/api/admin/skills' },
  { url: '/admin/sources', api: '/api/admin/sources' },
  { url: '/admin/support', api: '/api/admin/support' },
  { url: '/admin/tags', api: '/api/tags' },
  { url: '/admin/testimonials', api: '/api/admin/testimonials' },
  { url: '/admin/users', api: '/api/users' },
  // Record pages (#4493): with an id nobody has, the retry ends in "not found", not in the error card.
  { url: '/admin/acquisition/no-such-id', api: '/api/admin/post-campaigns/no-such-id' },
  { url: '/admin/candidates/no-such-id', api: '/api/users/no-such-id' },
  { url: '/admin/forms/no-such-id', api: '/api/admin/forms/no-such-id' },
  { url: '/admin/matching/rounds/no-such-id', api: '/api/admin/match-rounds/no-such-id' },
  { url: '/admin/mentor-applications/no-such-id', api: '/api/mentor-applications/no-such-id' },
  { url: '/admin/programs/no-such-id/journey', api: '/api/admin/programs/no-such-id/journey' },
  { url: '/admin/support/reports/no-such-id', api: '/api/admin/support/reports/no-such-id' },
];

async function signIn(page: Page, email: string) {
  const org = await prisma.organization.findFirstOrThrow({ where: { slug: 'default' } });
  await seedUser(email, PASSWORD, 'ADMIN', 'Load Failure Admin', org.id);
  await signInAndSettle(page, email, PASSWORD, '/admin');
}

test.describe('Admin screens say when something failed', () => {
  // A service worker answers its page's requests itself, past page.route().
  test.use({ serviceWorkers: 'block' });

  test('a panel that draws nothing when it is empty still says that it failed', async ({ page }) => {
    const email = uniqueEmail('panel-failure');
    const mentorEmail = uniqueEmail('panel-failure-mentor');
    try {
      await signIn(page, email);
      const org = await prisma.organization.findFirstOrThrow({ where: { slug: 'default' } });
      const mentor = await seedUser(mentorEmail, PASSWORD, 'MENTOR', 'Panel Failure Mentor', org.id);
      const answers = '**/form-answers';
      await page.route(answers, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"down"}' }));
      await page.goto(`/admin/mentors/${mentor.id}`);
      const failed = page.getByTestId('form-answers-failed');
      await expect(failed).toBeVisible();
      await page.unroute(answers);
      await failed.getByTestId('form-answers-failed-retry').click();
      await expect(failed).toHaveCount(0);
    } finally {
      await cleanupByEmail(mentorEmail);
      await cleanupByEmail(email);
    }
  });

  test('a list that cannot be loaded offers a retry instead of "none"', async ({ page }) => {
    test.setTimeout(240_000);
    const email = uniqueEmail('load-failure');
    try {
      await signIn(page, email);
      for (const { url, api } of LISTS) {
        await test.step(url, async () => {
          let down = true;
          const handler = (route: import('@playwright/test').Route) =>
            down && route.request().method() === 'GET' && new URL(route.request().url()).pathname === api
              ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"down"}' })
              : route.fallback();
          await page.route('**/api/**', handler);
          await page.goto(url);
          const failed = page.locator('main').getByTestId('load-error').first();
          await expect(failed).toBeVisible();
          // Never both: "it failed" and "there is nothing yet, create the first" (#4927).
          await expect(page.locator('main [data-testid^="empty-"], main [data-testid="invitations-empty"]')).toHaveCount(0);
          down = false;
          await failed.getByTestId('load-error-retry').click();
          await expect(page.locator('main').getByTestId('load-error')).toHaveCount(0);
          await page.unroute('**/api/**', handler);
        });
      }
    } finally {
      await cleanupByEmail(email);
    }
  });

  test('requisitions that cannot be loaded do not read as "none yet"', async ({ page }) => {
    const email = uniqueEmail('requisitions-failure');
    try {
      await signIn(page, email);
      let down = true;
      await page.route('**/api/requisitions?*', (route) => (down ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }) : route.fallback()));
      await page.goto('/admin/requisitions');
      const retry = page.getByTestId('requisitions-retry');
      await expect(retry).toBeVisible();
      await expect(page.getByTestId('empty-requisitions')).toHaveCount(0);
      down = false;
      await retry.click();
      await expect(retry).toHaveCount(0);
      await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
    } finally {
      await cleanupByEmail(email);
    }
  });

  test('the page of a record that is gone says so and leads back to its list', async ({ page }) => {
    test.setTimeout(120_000);
    const email = uniqueEmail('record-gone');
    const RECORDS: [string, string][] = [
      ['/admin/acquisition/no-such-id', '/admin/acquisition'],
      ['/admin/candidates/no-such-id', '/admin/candidates'],
      ['/admin/forms/no-such-id', '/admin/forms'],
      ['/admin/matching/rounds/no-such-id', '/admin/matching/rounds'],
      ['/admin/mentor-applications/no-such-id', '/admin/mentor-applications'],
      ['/admin/mentors/no-such-id', '/admin/mentors'],
      ['/admin/nudges/no-such-id', '/admin/nudges'],
      ['/admin/programs/no-such-id/journey', '/admin/cohorts'],
      ['/admin/requisitions/no-such-id', '/admin/requisitions'],
      ['/admin/support/reports/no-such-id', '/admin/support/reports'],
      ['/admin/surveys/no-such-id', '/admin/surveys'],
      ['/admin/surveys/no-such-id/results', '/admin/surveys'],
    ];
    try {
      await signIn(page, email);
      for (const [url, list] of RECORDS) {
        await page.goto(url);
        const gone = page.getByTestId('record-missing');
        await expect(gone, url).toBeVisible();
        await expect(gone.getByRole('link', { name: 'Back to the list' }), url).toHaveAttribute('href', list);
        await expect(page.getByRole('button', { name: 'Try again' }), url).toHaveCount(0);
      }
    } finally {
      await cleanupByEmail(email);
    }
  });

  test('a panel that cannot be loaded stays on the page and offers a retry', async ({ page }) => {
    test.setTimeout(180_000);
    const email = uniqueEmail('panel-failure');
    const PANELS: { url: string; api: string; testId: string }[] = [
      { url: '/admin/mentorship', api: '/api/admin/mentorship-requests', testId: 'request-queue-error' },
      { url: '/admin/integrations', api: '/api/admin/integrations/health', testId: 'integration-health-error' },
      { url: '/admin/integrations', api: '/api/admin/integrations/google/status', testId: 'google-status-error' },
      { url: '/admin/sla', api: '/api/admin/sla/compliance', testId: 'sla-compliance-error' },
      { url: '/admin/analytics', api: '/api/admin/analytics/attendance', testId: 'meeting-attendance-error' },
      { url: '/admin/invite', api: '/api/users', testId: 'invite-mentors-error' },
      // The choices of a picker: an empty picker reads as "there are none".
      { url: '/admin/candidates', api: '/api/admin/sources', testId: 'options-load-error' },
      { url: '/admin/offers', api: '/api/companies', testId: 'options-load-error' },
      { url: '/admin/placements', api: '/api/companies', testId: 'options-load-error' },
      { url: '/admin/matching/rounds', api: '/api/cohorts', testId: 'options-load-error' },
      { url: '/admin/newsletters', api: '/api/admin/newsletters/templates', testId: 'options-load-error' },
      { url: '/admin/board', api: '/api/users', testId: 'options-load-error' },
      { url: '/admin/mentorship', api: '/api/cohorts', testId: 'program-filter-error' },
      { url: '/admin/invite', api: '/api/projects', testId: 'invite-projects-error' },
      { url: '/admin/announcements', api: '/api/admin/announcements/estimate', testId: 'audience-options-error' },
      { url: '/admin/settings?tab=email', api: '/api/admin/email-test', testId: 'email-health-error' },
      // A figure of a report: without the line it was simply not there.
      { url: '/admin/analytics', api: '/api/admin/analytics/aging', testId: 'stage-aging-error' },
      { url: '/admin/analytics', api: '/api/admin/analytics/funnel', testId: 'funnel-kpi-error' },
    ];
    try {
      await signIn(page, email);
      for (const { url, api, testId } of PANELS) {
        await test.step(url, async () => {
          let down = true;
          const handler = (route: import('@playwright/test').Route) =>
            down && new URL(route.request().url()).pathname === api
              ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"down"}' })
              : route.fallback();
          await page.route('**/api/**', handler);
          await page.goto(url);
          await expect(page.getByTestId(testId)).toBeVisible();
          down = false;
          await clickAtRest(page.getByTestId(`${testId}-retry`));
          await expect(page.getByTestId(testId)).toHaveCount(0);
          await page.unroute('**/api/**', handler);
        });
      }
    } finally {
      await cleanupByEmail(email);
    }
  });

  test('the safeguarding keywords cannot be saved before they were read', async ({ page }) => {
    const email = uniqueEmail('keywords-failure');
    try {
      await signIn(page, email);
      let down = true;
      await page.route('**/api/admin/safeguarding/settings', (route) =>
        down && route.request().method() === 'GET' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }) : route.fallback(),
      );
      await page.goto('/admin/safeguarding');
      await expect(page.getByTestId('safeguarding-settings-load-error')).toBeVisible();
      await expect(page.getByTestId('safeguarding-settings-save')).toBeDisabled();
      down = false;
      await page.getByTestId('safeguarding-settings-load-error-retry').click();
      await expect(page.getByTestId('safeguarding-settings-save')).toBeEnabled();
    } finally {
      await cleanupByEmail(email);
    }
  });

  test('a settings form that did not load cannot be saved', async ({ page }) => {
    const email = uniqueEmail('settings-unloaded');
    const mentorEmail = uniqueEmail('settings-unloaded-mentor');
    try {
      await signIn(page, email);
      const org = await prisma.organization.findFirstOrThrow({ where: { slug: 'default' } });
      const mentor = await seedUser(mentorEmail, PASSWORD, 'MENTOR', `Scope Mentor ${Date.now()}`, org.id);
      let down = true;
      const fail = (route: import('@playwright/test').Route) =>
        down && route.request().method() === 'GET' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }) : route.fallback();
      await page.route('**/api/admin/settings', fail);
      await page.route('**/api/admin/evaluation-templates', fail);
      await page.goto('/admin/settings?tab=evaluation');
      await expect(page.getByTestId('evaluation-schedule-load-error')).toBeVisible();
      await expect(page.getByTestId('evaluation-schedule-save')).toBeDisabled();
      await expect(page.getByTestId('framework-save-MENTEE')).toBeDisabled();
      down = false;
      await page.getByTestId('framework-load-error-retry').click();
      await expect(page.getByTestId('framework-save-MENTEE')).toBeEnabled();
      await page.getByTestId('evaluation-schedule-load-error-retry').click();
      await expect(page.getByTestId('evaluation-schedule-save')).toBeEnabled();

      // A scope whose rows did not load still shows the previous scope's numbers.
      await page.goto('/admin/settings?tab=pipeline');
      await expect(page.getByTestId('stage-sla-save')).toBeEnabled();
      down = true;
      await page.route('**/api/admin/stage-sla?*', fail);
      await page.getByTestId('stage-sla-mentor').selectOption(mentor.id);
      await expect(page.getByTestId('stage-sla-load-error')).toBeVisible();
      await expect(page.getByTestId('stage-sla-save')).toBeDisabled();
      down = false;
      await page.getByTestId('stage-sla-load-error-retry').click();
      await expect(page.getByTestId('stage-sla-save')).toBeEnabled();
    } finally {
      await cleanupByEmail(mentorEmail);
      await cleanupByEmail(email);
    }
  });

  test('a save whose connection drops gives the button back and says so', async ({ page }) => {
    const email = uniqueEmail('save-offline');
    try {
      await signIn(page, email);
      const org = await prisma.organization.findFirstOrThrow({ where: { slug: 'default' } });
      await page.route('**/pipeline-stages', (route) => (route.request().method() === 'GET' ? route.fallback() : route.abort('connectionfailed')));
      await page.goto(`/admin/organizations/${org.id}/pipeline`);
      const save = page.getByTestId('pipeline-stages-editor').getByTestId('pipeline-stages-save');
      await save.click();
      await expect(page.getByTestId('pipeline-stages-editor').getByRole('alert')).toBeVisible();
      await expect(save).toBeEnabled();
    } finally {
      await cleanupByEmail(email);
    }
  });

  test('a refused save keeps what was typed and says why', async ({ page }) => {
    const email = uniqueEmail('save-failure');
    const mentorEmail = uniqueEmail('save-failure-mentor');
    try {
      await signIn(page, email);
      const org = await prisma.organization.findFirstOrThrow({ where: { slug: 'default' } });
      const mentor = await seedUser(mentorEmail, PASSWORD, 'MENTOR', `Refused Mentor ${Date.now()}`, org.id);
      await page.route(`**/api/users/${mentor.id}`, (route) =>
        route.request().method() === 'PATCH' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }) : route.fallback(),
      );
      await page.goto(`/admin/mentors?search=${encodeURIComponent(mentor.fullName)}`);
      await page.locator('main').getByRole('button', { name: 'Edit' }).first().click();
      const dialog = page.getByRole('dialog');
      await dialog.locator('input[type="number"]').fill('7');
      await dialog.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByTestId('toast-stack')).not.toBeEmpty();
      await expect(dialog.locator('input[type="number"]')).toHaveValue('7');
    } finally {
      await cleanupByEmail(mentorEmail);
      await cleanupByEmail(email);
    }
  });
});
