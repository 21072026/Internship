import { test, expect, type Page } from '@playwright/test';

// #4230: a link opened from a mail is only "invalid" when the server says so, and
// answers that were not recorded say that they were not. The API is answered
// here, so no token has to exist.

const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** Drops every request to `url` until `restore()`, which answers with `then`. */
async function drop(page: Page, url: RegExp, then: { status: number; body: unknown }) {
  let down = true;
  await page.route(url, (route) => (down ? route.abort() : route.fulfill(json(then.status, then.body))));
  return { restore: () => { down = false; } };
}

test('a survey that could not be read is not an invalid link, and unsent answers say so', async ({ page }) => {
  let get: 'limited' | 'open' = 'limited';
  let post: 'offline' | 'refused' | 'ok' = 'offline';
  await page.route(/\/api\/surveys\/respond/, (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill(get === 'limited' ? json(429, { error: 'Too many requests' }) : json(200, {
        state: 'open',
        survey: { title: 'Synthetic survey', anonymity: 'IDENTIFIED', questions: [{ key: 'best', type: 'SHORT_TEXT', required: true, label: 'What worked?', helpText: null, options: null }] },
      }));
    }
    if (post === 'offline') return route.abort();
    return route.fulfill(post === 'refused' ? json(400, { state: 'invalid_answers', errors: { best: 'too_long' } }) : json(200, { state: 'answered' }));
  });
  await page.goto('/s/any-token');
  await expect(page.getByTestId('survey-load-error')).toBeVisible();
  await expect(page.getByTestId('survey-state-invalid')).toHaveCount(0);
  get = 'open';
  await page.getByTestId('survey-load-error-retry').click();

  await page.getByRole('textbox', { name: 'What worked?' }).fill('The check-ins');
  await page.getByTestId('survey-submit').click();
  await expect(page.getByTestId('survey-send-error')).toContainText('No connection');
  await expect(page.getByRole('textbox', { name: 'What worked?' })).toHaveValue('The check-ins');

  post = 'refused';
  await page.getByTestId('survey-submit').click();
  await expect(page.getByTestId('survey-q-best').getByRole('alert')).toHaveText('This answer is too long.');
  await expect(page.getByTestId('survey-send-error')).toHaveCount(0);

  post = 'ok';
  await page.getByTestId('survey-submit').click();
  await expect(page.getByTestId('survey-thanks')).toBeVisible();
});

test('a meeting rating that was not recorded is offered again', async ({ page }) => {
  const api = await drop(page, /\/api\/meeting-feedback\//, { status: 200, body: { feedback: { happened: true, helpfulness: 4, note: null } } });
  await page.goto('/meeting-feedback/any-token');
  await expect(page.getByTestId('meeting-feedback-failed')).toBeVisible();
  await expect(page.getByTestId('meeting-feedback-invalid')).toHaveCount(0);
  api.restore();
  await page.getByTestId('meeting-feedback-failed-retry').click();
  await expect(page.getByTestId('meeting-feedback-saved')).toContainText('4/5');
});

test('an unsubscribe that did not get through is offered again, and an unknown link is still invalid', async ({ page }) => {
  const api = await drop(page, /\/api\/unsubscribe$/, { status: 400, body: { error: 'Invalid link' } });
  await page.goto('/u/any-token');
  await expect(page.getByTestId('unsubscribe-failed')).toBeVisible();
  await expect(page.getByTestId('unsubscribe-invalid')).toHaveCount(0);
  api.restore();
  await page.getByTestId('unsubscribe-failed-retry').click();
  await expect(page.getByTestId('unsubscribe-invalid')).toBeVisible();
});
